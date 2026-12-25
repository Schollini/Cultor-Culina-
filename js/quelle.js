// Eine Rezeptvorlage (Beschreibung, Seitentext, Rezept-Block) in nummerierte Zeilen teilen und hinterher prüfen, ob die KI
// etwas verloren, verändert oder erfunden hat (ohne Oberfläche, darum gut testbar).
import { ABOUT, ALONE, COUNTABLE, NUM, SEASONS, UNIT, bare, byLetter, measuresIn, memo, parseIngredient, rx, splitAmounts, tidy, toNumber, unitLabel, unitName, unitOf, when } from './mengen.js';

// ---------- Woran man Überschriften, Anweisungen und Beiwerk erkennt
const WORD = {
  ingr: '(?:koch)?rezept(?: und| &|,)? (?:die )?zutaten|zutaten(?:[- ]?(?:liste|übersicht))?|einkaufs(?:liste|zettel)|(?:ihr|du) (?:brauchst|braucht|benötigst|benötigt)|(?:das |was )(?:ihr |du )?(?:brauchst|braucht|benötigst|benötigt)(?: (?:ihr|du))?|ingredients?|(?:shopping|grocery) list|groceries|what(?:’|\')?s (?:inside|in it)|(?:all |what )?you(?: wi|’|\')?(?:ll)? need(?! to)|ингредиенты|продукты|(?:что |вам |нам )?(?:понадобится|потребуется|надо|нужно)|інгредієнти|складові|(?:вам |нам )?(?:знадобиться|потрібно)|(?:\\p{L}+ )?malzemeler(?:i|imiz)?|(?:\\p{L}+ ){1,4}[iİ]çin (?:gerekli )?malzemeler|ingredienti|ingrédients|ingredientes|składniki|ingrediënten',
  step: '(?:rezept )?zubereitung(?:sschritte)?|schritt für schritt(?:[- ]?anleitung)?|step[- ]by[- ]step(?: (?:instructions|guide|recipe))?|пошаговое приготовление|пошаговый рецепт|(?:important )?cooking (?:notes|instructions|steps|method)|zuberietung|zubereiten|anleitung|(?:und )?so geht(?:’|\')?(?:s| es)?|(?:und )?so wird(?:’|\')?s gemacht|(?:und )?so (?:einfach|schnell|leicht) (?:geht(?:’|\')?s|geht es|ist (?:die zubereitung|das|es)|wird(?:’|\')?s gemacht)|machste so|so (?:wird|werden|gelingt|gelingen|machst du|bereitest du)|vorgehen(?:sweise)?|(?:arbeits|koch|back)?schritte|backtag|method|directions?|instructions?|preparation|steps?|how to make(?: it)?|what to do|(?:what )?you(?:’|\')?ll need to do|приготовление|приготування|спосіб приготування|готовим(?= *:| *$)|(?:способ|процесс|рецепт) приготовления|пошаговый рецепт|как (?:делать|(?:при)?готовить|сделать|сварить|испечь)|инс\\p{L}{0,2}рукци[ия]|(?:\\p{L}+ ){0,5}nasıl yapılır|(?:\\p{L}+ ){0,4}(?:yapılışı|hazırlık|hazırlama(?:sı)?|yapımı|YAPILIŞI|hazırlanışı|HAZIRLANIŞI)|preparazione|procedimento|esecuzione|come (?:fare|preparare|si (?:fa|prepara))|préparation|réalisation|étapes|comment (?:faire|préparer|réaliser)|preparación|elaboración|modo de (?:preparación|hacer|preparo)|cómo (?:hacer|preparar)|paso a paso|przygotowanie|wykonanie|sposób (?:przygotowania|wykonania)|jak (?:zrobić|przygotować)|bereiding(?:swijze)?',
  tip: 'tipps?(?: und (?:hinweise|tricks))?|(?:ganz |sehr |super )?wichtig|(?:wichtige )?hinweise?|notizen?|(?:important |additional |extra |chef(?:’|\')s )?notes?|(?:recipe )?tips?|good to know|gut zu wissen|aufbewahrung|haltbarkeit|storage|variationen|varianten|variante|(?:полезные )?советы?|примечани[ея]|на заметку|(?:мои |главные |маленькие )?секреты|(?:возможные |важные )?нюансы(?: рецепта| приготовления)?|рекомендации(?! для)|(?:маленькие )?хитрости',
  end: '(?:benötigtes |verwendetes |nützliches )?(?:\\p{L}+(?:® ?-?|-| -) ?)?(?:zubehör|equipment)|(?:pan|tin|dish) size|formgröße|größe der form|backform|küchen(?:geräte|helfer|utensilien)|utensilien|kitchen tools|инвентарь|(?:hash)?tags|keywords|schlagw[oö]rter|suchbegriffe|теги|disclaimer|haftungsausschluss|impressum|credits|(?:nährwerte?(?:angaben)?|kalorien|makros?|macros?|calories|kcal|nutrition(?:al)?(?: facts| information)?)(?: (?:pro|per|je|for) (?:\\d+ )?\\p{L}+)?|(?:pro|per|je) (?:portion|stück|person|serving|bowl|slice|piece)|на (?:100 ?(?:г|гр|грамм\\p{L}*)|(?:одну )?порцию)|(?:химический|пищевой) состав|таблица (?:мер|перевод\\p{L}*)|пищевая (?:и энергетическая )?ценность|калорийность(?: \\p{L}+)?|таблица (?:перевода|мер)(?: \\p{L}+){0,3}|энергетическая ценность|кбжу|(?:das könnte|empfehlungen für|recommended for|рекомендации для|смотрите также|похожие видео|weitere rezepte|mehr rezepte|ähnliche rezepte|kommentare?|bewertungen|related|you may also|more recipes|comments?|(?:похожие|другие|еще|ещё) рецепты|рецепты других|читайте также|комментарии)(?!\\p{L}).{0,40}',
};
const HEADING_RE = Object.entries(WORD).map(([sec, words]) => [sec, rx(`^(?:(?:(?:so+|also|okay|итак),?|hier(?: sind| kommen)?|die|das|alles,?|alle|all|unsere|meine|deine|eure|benötigte|zusätzliche|weitere|restliche|необходимые|нужные|für die|the|your|my|additional|other) )*(${words})(?!\\p{L})\\s*(.*)$`, 'iu')]);
// „Tiramisù classico: il procedimento“, „Lasagne Zutaten“: Bei einer echten Seitenüberschrift darf das Wort auch am Ende stehen
const LAST_WORD_RE = Object.entries(WORD).slice(0, 3).map(([sec, words]) => [sec, rx(`^(.*[\\s:–-])(?:${words})\\s*[:?]?$`, 'iu')]);
// „Rezept für 2 Personen:“, „Für 4 Portionen“
const FOR_SOME = rx(/^(?:für|for|для) (?:\p{L}+ ){1,3}(?:etwas|ein wenig|немного|some|a little) \p{L}+(?: \p{L}+)?$/iu); // „Für das Backblech etwas Fett“ ist eine Zutat
const FOR_N = rx(/^(?:(?:mein |das )?rezept |recipe |рецепт )?(?:für|for|на|для) (?:ca\.? ?|etwa )?\d+(?: ?[-–] ?\d+)? ?\p{L}+(?: \p{L}+)?(?: ?\([^()]*\))?\s*:?$|^(?:rezept|recipe|рецепт) ?\((?:für |ergibt |for |makes |на )?(?:ca\.? ?|etwa )?\d+(?: ?[-–] ?\d+)? ?\p{L}+(?:,[^()]{2,50})?\)\s*:?$/iu);
// „Für die Kartoffeln brauchst du:“
const NEED = /^(.{0,40}?),? ?(?:brauchst du|braucht ihr|benötigst du|benötigt ihr|you need|(?:(?:вам|нам) )?(?:нужн[оы]|понадоб[ия]тся|потребу[ею]тся))(?: ?\([^()]{2,40}\))?\s*:?$/iu;
const YOU_NEED = when(/brauch|benötig|nimmst|nehmt|need|понадобится|потребуется/i, `^(?:(?:so+|also|okay?),? )?(?:(?:dafür |dazu |für (?:de[nr]|die|das|(?:m|uns(?:e|er)?|dies)?eine?[nmrs]?|unser[en]*|diese[nrs]?) (\\p{L}[^,.:;!?\\d]{2,40}) )?(?:(?:ihr|man) braucht|du brauchst|braucht (?:ihr|man)|brauchst du|wir brauchen|brauchen wir|brauche ich|ich brauche|benötigst du|benötigt (?:ihr|man)|benötigen wir|nimmst du|nehmt ihr)|you(?:['’]ll| will)? need|(?:вам |нам )?(?:понадобится|потребуется)) (?:nur |just |only |всего )?((?:${ABOUT} ?)?${NUM}(?: ?(?:${UNIT})(?!\\p{L})|(?= \\p{L})).+)$`, 'iu');
const PART = rx(/^(?:für|for|для|zum|zur|per|pour|para)\s+(?:den|die|das|dein\p{L}*|euer\p{L}*|the|your|il|la|le|lo|les|el)?\s*\p{L}/iu);
const SERVE = /^(?:zum )?(?:servieren|garnieren|garnitur|dazu|serving(?: suggestions?)?|serve|to serve|for serving|(?:to|for|on) top(?:ping)?|garnish|для подачи|подавать)(?: mit| with| с)?\s*:?$/iu;
const EXTRA = rx(/^(?:to finish|toppings?|außerdem|dazu|extras?|sonstiges|optional|gewürze?|spices?|seasonings?|herbs?|kräuter|(?:to |for )?garnish(?:es|ing)?|garnitur|garnierung|deko(?:ration)?|специи|приправы|зелень)(?!\p{L})/iu);
const NO_GROUP = rx(/^units?$|^(?:im überblick|auf einen blick|dafür|dazu|hierfür|nur|man|noch|heute|alles)$|^(?:dann|danach|anschließend|zuerst|nun|jetzt|then|next|finally|first|now|затем|потом|далее|теперь|сначала)\P{L}*$|drucken|speichern|teilen|bewert|newsletter|anzeige|werbung|rezept|portion|person|folg(?:e|t) |instagram|facebook|youtube|musik|kapitel|kontakt|nutzer|zuschauer|print|save|share|recipe|serving|follow|subscribe|music|chapters|timestamps|contact|connect|disclaimer|links?(?!\p{L})|рецепт|порци|подпис|верси[яи](?!\p{L})/iu);
const RECIPE_WORD = rx(/rezept|recipe|рецепт|tarif(?:i|ler)(?!\p{L})|ricett[ae]|recette|receta/iu);
const RECIPE_HEAD = rx(/^(?:das |the |la |il )?(?:rezept|recipe|рецепт|ricetta|recette|receta|tarif)(?!\p{L})/iu);
const STEP_NO = /^(?:(?:schritt|step|шаг|passo|paso|étape|adım|krok|stap)\s*(?:nr\.? ?|№ ?)?\d{1,2}|\d{1,2}[.)]? ?(?:schritt|step|шаг))\s*[:.)–-]?$/iu;
// Auf ganzen Seiten: „Cook Time: 00:50“ ist kein Schritt, „Deutsch / English“ und „1x 2x 3x“ sind Knöpfe
const META = rx(/^(?:(?:eine|1|jede) portion (?:hat|enthält|wiegt|entspricht|ergibt|ist|sind)|общее время(?: приготовления)?|(?:prep\p{L}*|cook\p{L}*|bak\p{L}*|total|additional|active|resting|chill\p{L}*)\s*time|(?:\p{L}+-? ?(?:\/|und|&) ?)?\p{L}*(?:zubereitungs|vorbereitungs|arbeits|gesamt|warte|ruhe|koch|back)\p{L}*zeit|zeitaufwand|время (?:под|при)готовления|temp[os]\p{L}* d[ei]|tiempo de)\s*:?\s*(?:ca\.? ?|etwa )?[\d:]/iu);
const DURATION = rx(/^(?:ca\.? ?|etwa )?\d{1,3}(?:[.,:]\d+)?(?: ?[-–] ?\d{1,3})? ?(?:min(?:uten?)?|std|stunden?|h|minutes?|mins?|hours?|hrs?|мин\p{L}*|час\p{L}*)\.?(?: \d{1,2} ?(?:min(?:uten?)?|minutes?|mins?|мин\p{L}*)\.?)?$/iu);
// „Ergibt ca. 15 Stück“, „на 12 шт.“, „Pfannkuchen (ca. 10 Stück)“ über der Liste
const SOME_PIECES = '(?:ca\\.? ?|etwa |about |около |примерно )?\\d+(?: ?(?:[-–]|bis|to|oder) ?\\d+)? ?(?:stück(?:e|chen)?|stk|pieces?|pcs|штук\\p{L}{0,2}|шт)\\.?';
const YIELD = rx(`^\\P{L}*(?:(?:ergibt|ergeben|reicht für|reichen für|für|macht|makes|yields?|for|на|выход|получится|получается|хватит на|menge|anzahl|stückzahl)\\P{L}+)?${SOME_PIECES}\\P{L}*$`, 'iu');
const THAT_MANY = `(?:\\((?:ergibt |für |makes |for |на )?|(?:ergibt|für|makes|for|на) )${SOME_PIECES}\\)?`;
const YIELD_BEHIND = rx(`^[^\\d]{3,60}${THAT_MANY}\\P{L}*$`, 'iu');
const MANY_AT_END = rx(`\\s*${THAT_MANY}(?=\\P{L}*$)`, 'iu');
const BUTTON = /^(?:zutat|menge|einheit|amount|quantity|unit|количество|кол-во|deutsch|englisch|english|german|metri(?:sch|c)|imperial|us(?: customary)?|scale|weniger|mehr|less|more|\d ?x|(?:artikel |rezept |seite |recipe )?(?:teilen|drucken|speichern|merken|anmelden|registrieren|kommentieren|bewerten|weiterlesen|share|print|save|log ?in|sign ?up|subscribe|rate|pin)(?: mit)?|(?:mehr|weniger) (?:anzeigen|lesen|erfahren)|(?:read|show) (?:more|less)|jump to recipe|zum (?:produkt|shop|artikel|angebot)|(?:view|to) product|(?:shop|buy) now|jetzt (?:kaufen|bestellen|shoppen)|in den warenkorb|add to cart|ausverkauft|отправить|ответить|поделиться|сохранить|распечатать|войти|порци[йи]):?$/iu;
const MENU = rx(/^(?:das|dieses|unser|the|this|our) (?:rezept|recipe)(?!\p{L})[^.]{0,60} (?:ist|is|gelingt|stammt)(?!\p{L})|meld(?:en sie sich|e dich) an|merkliste|newsletter|cookie|datenschutz|whatsapp|kundenkonto|per e-mail|(?:app|pdf) (?:laden|herunterladen)|оценить рецепт|комментари|фотоотч|прикрепить|ярлык|(?:выключать|гасить) экран|экран не гас|на кол-во порций|заменить продукты|сохранить в pdf|об ошибке|^добавить в (?!\p{L}+ (?:и|вод|молок|бульон|тест|фарш|соус))/iu);
// „2.) Käse-Schinken-Tornado“ und „10♥Gemüsesticks mit Quark“ über „Zutaten“: der Name des nächsten Rezepts
const NEXT_DISH = /^\d{1,2}(?: ?[&+–-] ?\d{1,2})?(?:\.\)|[.):]| ?(?:[♥❤⭐✨▶►➡👉💛💚💙💜🧡🖤🤍💕🌟]\uFE0F?)+) ?\p{Lu}/u;
const SIGNED = rx(/^(?:eure?|deine?|your|ваша?|твоя?) \p{Lu}[\p{L}-]+\P{L}*$/iu); // „Eure Anna“
const CHAPTER = rx(/^\P{L}*\d{1,2}:\d{2}(?!\d)/u); // „0:19 Hefeteig zubereiten“
const RECIPE_NO = /^(?:rezept|recipe|рецепт)\s*(?:#|nr\.?|№)?\s*(\d{1,2})(?!\d)/iu;

// Kochverben: im Deutschen irgendwo in der Zeile, im Englischen am Satzanfang, im Russischen an der Endung
const DE_VERB = `(?:\\p{L}*(?:${byLetter('backen|kochen|rühren|mischen|schneiden|hacken|braten|garen|kneten|würzen|schlagen|schälen|stellen|geben|gießen|lassen|pürieren|schmelzen|kühlen|dünsten|rösten|grillen|mixen|waschen|füllen|wenden|ziehen|ruhen|heizen|hitzen|panieren|halbieren|vierteln|würfeln|frieren|frittieren|träufeln|wälzen|tauchen|drücken|legen|tropfen|fügen|köcheln|streichen|decken|streuen|marinieren|garnieren|bereiten|lösen|kleinern|raspeln|pressen|quirlen|löschen|reduzieren|weichen|stampfen|nehmen|stechen|schichten|falten|sieben|hobeln|binden|spritzen|quellen|gehen|setzen|tränken|schäumen|fetten|toasten|kommen|wickeln|fixieren|heben|entfernen|entkernen|putzen|trocknen|tupfen|passieren|verfeinern|gratinieren|zupfen|klopfen|spülen|schwenken|schlitzen|flambieren|blanchieren|andicken|stäuben|verzieren|dekorieren|gelieren|karamellisieren|schwitzen|wärmen|bräunen|bürsten|dämpfen|drehen|dressieren|massieren|pinseln|salzen|schieben|emulgieren|filetieren|filtern|glasieren|glätten|häuten|kandieren|knicken|mahlen|mörsern|pellen|pfeffern|pflücken|platzieren|pochieren|portionieren|quetschen|raffeln|säubern|schaben|schmoren|schreddern|schütteln|schütten|simmern|spicken|stocken|stopfen|stürzen|temperieren|tranchieren|trennen|wässern|schnippeln|sprühen|rupfen|seihen')})|${byLetter('ab(?:brausen|messen|schöpfen|schrecken|wiegen)|(?:an|be)feuchten|(?:an|ein)ritzen|(?:auf|an)tauen|auftragen|aus(?:breiten|kleiden|kratzen|walzen|wellen|wringen)|(?:aus|ab|um|zurück|herunter|runter|hoch|höher)schalten|be(?:mehlen|netzen|schweren)|(?:auf|an|zer|ab|durch)?brechen|(?:ein|ver|unter|weiter|durch|weiterver)arbeiten|einbetten|eindicken|einkerben|ent(?:beinen|saften|steinen)|erkalten|einölen|(?:ver)?schließen|(?:über|auf)brühen|verdünnen|versiegeln|(?:heraus|raus|wieder)?holen|zer(?:bröseln|krümeln|stoßen)|(?:auf|zu|um|zusammen|ein|über)klappen|(?:dazu|hinzu|hinein|rein|drauf)tun|anordnen|auflockern|süßen(?=\\P{L}*$|[.,;]| und)|(?:aus|ein|auf|zusammen)?rollen|(?:ver|unter|zusammen|durch)mengen|(?:ab|ein|fein|grob|ver|zer)?reiben|(?:aus|ab)?formen|(?:auf|ver|zer)?teilen|abschmecken|anrichten|servieren|überprüfen|bestreichen|bepinseln|kommt|gib|gebt|gebe|nimm|nehmt|schneide|rühre|mische|backe|koche|brate|würze|stelle|lasse'
  + '|heize|erhitze|verrühre|vermische|vermenge|verteile|füge|gieße|schäle|püriere|knete|forme|bestreiche|bestreue|serviere|garniere|wasche|hebe|schlage|lege|würfle|halbiere|viertele|schmelze|mixe|zerdrücke|röste|paniere')})`;
// Enden wie ein Kochverb, sind aber keins („ergeben“, „entdecken“, „mit Gewürzen“, „Schweinebraten“)
const NO_VERB = rx(/(?:^|\s)(?:paar|einige|wenige|\d+) tropfen(?!\p{L})|^(?:top (?:patterns|recipes|posts|stories|news|picks|sellers|rated|\d+)|brown (?:sugar|rice|butter|lentils)|roast (?:beef|chicken|pork)|season(?:ing|ed)? salt|cool whip|top (?:sirloin|round)|dip mix|stir[- ]fry sauce)|спагетти|паприки|(?:er|an|ver|aus|weiter)geben|(?:ver|an)wenden|(?:be|vor|fest|er)stellen|(?:zu|ver|hinter)lassen|(?:teil|zu)nehmen|(?:be|vor|an|will)kommen|(?:^|[^\p{L}])(?:be|er|um)ziehen|überlegen|übersetzen|vorschlagen|erfüllen|entdecken|gewürzen|nach(?:kochen|backen)|(?:schweine|sauer|rinder|kalbs|puten|krusten|hack|roll)braten|ge(?:backen|braten|waschen|salzen|mahlen)|\p{L}*trocknete[nrsm]?(?!\p{L})|(?:schoko\p{L}*|kokos|mandel|käse|nuss|zitronen|orangen|möhren|karotten|kürbis|gemüse|zartbitter)raspeln|(?:speck|brot|käse|schinken|butter|kartoffel|zwiebel|tomaten|gurken|feta|kürbis|eis|toast|gemüse|fleisch|paprika|schoko\p{L}*|mozzarella|hähnchen|apfel|mango|avocado|lachs)würfeln|quellen? ?:|(?:^|[^а-яё])(?:слу)?чаем(?![а-яё])|(?:rest|top|set) of (?:the|your)|(?:цитир|комментир|голос|регистрир)овать(?:ся)?|(?:со|пере)хранить|поделит(?:ь|е)с[ья]|(?:по|про)?(?:смотр|чит|уз?на|каз|купи|зака|ска[чз]|зна|писа|пробова)[аеи]?ть|(?:хот|люб|вид|смотр|посмотр|пиш|напиш|подпиш|скаж|пройд|перейд|вступа|чита|почита|узна|пробу|укаж|зна|дела)(?:и|й)те(?:сь)?/giu);
const PASSIVE = rx(/(?:^|[^\p{L}])(?:wird|werden|wurde)(?!\p{L}).*(?:backen|braten|kocht|gegart|rührt|mischt|mengt|schnitten|würzt|schlagen|knetet|formt|rollt|füllt|gossen|geben|gelegt|gestellt|heizt|hitzt|röstet|grillt|hackt|kühlt|schmolzen|streut|strichen|teilt|gehoben|garniert|serviert|püriert|schält|waschen|getropft|gerieben|zerrieben|gepresst|ge?zogen|gehobelt|getrennt|gedünstet|gedämpft|geschmort|gestürzt|gestochen|gewürfelt|halbiert|geviertelt|entfernt|entkernt|stäubt|gefaltet|gewendet|gelöst|gelöscht|geweicht|reduziert|gesiebt|getaucht|gewälzt|paniert|frittiert|mariniert|träufelt|pinselt|gefettet|gedrückt|gesetzt|geschichtet|geschwitzt|gezupft|gespült|geputzt|gewickelt|zerkleinert|geraspelt|getoastet|geschäumt|verziert|dekoriert|belegt|bedeckt|gedeckt|verquirlt)(?!\p{L})/iu);
const EN_VERB = byLetter('bake|cook|mix|stir|chop|cut|fry|boil|serve|blend|roast|add|whisk|knead|heat|season|peel|pour|fold|simmer|chill|coat|dip|press|place|freeze|drain|strain|melt|drizzle|set|divide|slice|dice|mince|toss|spread|brush|grill|steam|marinate|combine|transfer|remove|reduce|sprinkle|top|layer|roll|shape|form|rest|cool|cover|refrigerate|preheat|beat|crack|squeeze|grate|rinse|wash|soak|stuff|wrap|flip|turn|brown|saut[eé]|toast|garnish|spoon|scoop|scramble|bring|let|leave|put|take|return|line|grease|arrange|assemble|make|prepare|cube|crush|dissolve|keep|reserve|discard|finish|deglaze|sear|pat|trim|score|rub|soften|fluff|pulse|process|puree|mash|skewer|thread|tuck|crimp|pipe|baste|broil|sift|temper|separate|adjust|repeat|dollop|smash|tear|swirl|wait|unmold|unroll|lay|allow|store|start (?:by|with)|use (?:an?|the|your)|continue|warm (?:the|up|an?)|taste and|(?:blanch|blitz|braise|break|caramelize|carve|check|debone|decorate|deseed|dredge|drop|empty|fill|flatten|gather|grind|halve|hollow|incorporate|infuse|insert|invert|julienne|ladle|lift|loosen|lower|massage|measure|microwave|moisten|nestle|open|pack|parboil|pick|pierce|poach|pop|prick|proof|pull|punch|push|raise|reheat|rotate|scald|scatter|scrape|scrub|seal|shake|shave|shred|sieve|skim|slather|slide|smear|smother|spray|stack|start|steep|stew|stretch|strip|submerge|switch|tenderize|thaw|thicken|throw|tie|tilt|tip|truss|twist|unwrap|weigh|whip|whizz|wipe|(?:pan|stir|air|deep)-?fry|slow[- ]cook) (?:the|it|them|this|these|each|your|all|both|in|into|on|onto|over|with|up|out|off|down|until|some|an?|any|everything|half|together|well|gently|lightly|evenly)|(?:bloom|bread|butter|char|clean|core|cream|crisp|crumble|dot|dry|dust|flour|frost|glaze|pinch|pit|plate|pound|quarter|refresh|render|salt|sandwich|smoke|smooth|sweat|taste|thin|zest) (?:the|it|them|each|your|both)');
// Russisch: „добавьте“, „перемешайте“, „варить“ und die Wir-Form „добавляем“, „варим“, „режем“
const RU_VERB = '[а-яё]{2,}(?:[иьй]те|ить|ать|ять|еть|[а-яё]ыть|нуть|[а-яё]ечь|вести)(?:сь|ся)?(?![а-яё])|(?:^|[^а-яё])ввести(?![а-яё])|(?:^|[^а-яё])[а-яё]*(?:[аеуя][её]м|(?:вар|сол|став|туш|жар|чист|вод|готов|крош|руб|дел|лож|мес|цед|кипят|перч|леп|топ|том|студ|хлад|един|крас|мельч|бав|прав|мягч)им|сыпл?ем|(?:реж|клад|бер|возьм|ль|бь|печ)[её]м)(?![а-яё])|^(?:моем|тр[её]м) (?=[а-яё])';
// „Нарежь лук“, „добавь соль“: Freunde sagen in Rezepten „du“. Wörter, die auch etwas anderes heißen („три“, „мой“), fehlen hier
const RU_START = rx(/^[^\p{L}\d]*(?!мать|нить)[а-яё]{2,}(?:[аияеуы]ть(?:ся)?|[иьй]те|[аеуя][её]м)(?![а-яё])/iu); // „Обжарить лук 3 шт. с морковью 2 шт.“
const RU_DO = byLetter('(?:на|по|раз|от|об|вы)?режь|(?:до|при)бавь|добавляй|(?:пере|с|по|за|раз|вы)?мешай|(?:по|о|от|вы)?ставь|(?:от|с|по|про|при)?вари|проварь|сделай|продолжай|растяни|прокрути|увеличь|растолки|(?:об|по|за|под)?жарь|(?:по|про)туши|туши (?=\\d|на |под |до |вс[её] |около |ещ[её] )|(?:за|ис|про)?пеки|(?:вы|за)пекай|(?:разо|на|подо|про)грей|(?:на|за|при)крой|(?:по|о)чисть|(?:на|по|про|пере|разо)три|(?:в|раз|от)збей|(?:раз|с|от|про)бей|взбивай|(?:по|под)соли|(?:по|на)?перчи|приправь|охлади|остуди|подожди|(?:по|вы|раз|пере|у|в|с|от)ложи|доведи|подавай|убери|сними|вынь|достань|нашинкуй|измельчи|(?:с|за|на|по|в|вы|пере|до)лей|(?:по|в|за|об|при)сыпь|укрась|замеси|раскатай|(?:с|за|пере)верни|скрути|(?:с|на|об|про)мажь|обмакни|обваляй|(?:про|по)мой|замочи|(?:от|вы)ожми|выжми|раздави|сформируй|слепи|приготовь|возьми|проткни|дай|раздели|соедини|введи|просей|растопи|размягчи|выдави|заправь|наполни|нафаршируй|распредели|разровняй|процеди|уменьши|выключи|включи');
const ACTION = rx(`(?:^|[^\\p{L}])${DE_VERB}(?!\\p{L})|^(?:then|now|next|finally|lastly|meanwhile|first(?:ly)?|again|after (?:that|this)|(?:careful|slow|gent|light|even|quick|thorough|immediate|gradual)ly|(?:in|on|with|using) (?:an?|the|your|another) [^,.]{3,40}|for the [^,.:]{3,30}|to (?:make|serve|assemble|prepare|cook)[^,.:]{0,30}|(?:while|after|as soon as|if) [^,.]{3,60}(?=, )|(?:once|when) [^,.]{3,60})?,? ?(?:${EN_VERB})(?!\\p{L}|-\\p{Lu})|(?:^|[.!:] |, |dann |danach |nun |anschließend |und )(?!(?:wenn|denn|dann|wann|schon|möcht|könn|hab|woll|soll|müss|dürf|mög|kenn|wiss|find|lieb|seh|les|schau|werd|folg|klick|besuch|abonn|denk|acht)\\p{L}*)\\p{L}{3,}n Sie(?!\\p{L})|${RU_VERB}|(?:^|[^а-яё])(?:${RU_DO})(?![а-яё])`, 'iu');
// „Öl zum Frittieren“ und „oil for frying“ sind Zutaten, keine Anweisungen
const PURPOSE = rx(/(?:^|[^\p{L}])(?:(?:zum|zur|fürs|for|для)\s+(?:das |die |den |the )?(?:\p{L}+en (?:und|oder|&|\/) \p{L}+en(?=[\s.,)]*$)|\p{L}+)|(?:люб(?:лю|ит|им|ите|ят|ишь)|нрав[ия]тся|хо(?:чу|чет|тим|тите|тят|чешь|чется)|обожа\p{L}+|love|like)\s+(?:to )?(?:\p{L}+ )?(?:готовить|печь|варить|жарить|cook|bake)(?!\p{L}))/giu);
// „Danach stellst du den Teig kalt“, „nimmst du ihn heraus“, aber nicht „kannst du“ oder „brauchst du“
const YOU_DO = rx(/(?:^|[^\p{L}])(?!(?:kann|könnte|möchte|ha|häb|hätte|bi|will|wollte|brauch|benötig|finde|sieh|mag|mus|muss|müsste|soll|sollte|darf|weiß|lieb|such|folg|bekomm|erhäl|kenn|wir|wär|würde|denk|glaub|komm|geh|is|mach|spar|verhinder|ha|frag|les|erfähr|wünsch|willst|hätt|dürfte)s?t)\p{L}{3,}s?t du(?!\p{L})/iu);
// Aufzählungszeichen und Nummern am Anfang stören: „* Place the chicken …“, „1. Add the onion“
const inner = (s) => bare(s).replace(/^\d{1,2}[.)] +/, '');
const VERB_NOUN = rx(/(?:^|[^\p{L}])(?:[Dd]as|[Dd]em|[Bb]eim|[Zz]um|[Vv]om|[Ii]m) \p{Lu}\p{Ll}+(?:en|n)s?(?: (?:und|oder|&) \p{Lu}\p{Ll}+(?:en|n))?(?!\p{L})/gu); // „das Anbraten“
const UK_VERB = rx(/\p{L}{3,}(?:[аяиі]ти|[жч]те|іть|[єиї]мо)(?:ся)?(?!\p{L})/iu); // ukrainisch: „змішати“, „наріжте“, „посоліть“
// Auch ohne і und ї in der Zeile: „Викласти начинку“, „Варимо“, „Додай картоплю“
const UK_DO = rx(/^\P{L}*[а-яіїєґ'’ʼ]{2,}(?:[аяи]ти|[еє]рти|екти|класти|вести|нути)(?:ся)?(?![а-яіїєґ])|^\P{L}*пекти |(?:^|[^а-яіїєґ])(?:[а-яіїєґ'’ʼ]*(?:став|вар|сол|клад|вод|роб|ріж|смаж|бер|чист|печ|міс|ліп|туш|перч|студ|холод|діл|крас|готов|лож|да)[иеє]мо|(?:на|по|роз|від)?ріж|дода(?:й|вай)|(?:пере|з|по|за|роз|ви)?мішай|(?:по|від)став|залиш|(?:від|з|по|про)?вари|(?:об|по|під)?смаж|(?:про|по)?тушкуй|(?:за|с)печи|(?:ви|за)пікай|(?:розі|на|піді)грій|(?:на|за)крий|(?:по|о)чисть|(?:з|роз)бий|посоли|поперчи|приправ|охолоди|остуди|зачекай|(?:по|ви|роз|пере)клади|доведи|подавай|прибери|зніми|вийми|дістань|нашинкуй|подрібни|(?:з|за|на|по|в|ви)лий|(?:по|в|за|об|при)сип|прикрась|склади|лиши|заміси|розкачай|згорни|скрути|загорни|змасти|обмокни|обваляй|(?:про|по)мий|замочи|відіжми|сформуй|зліпи|приготуй|візьми|дай|заправ|поєднай|відділи|переверни|відправ|розчини|(?:на|по|про|роз)три)(?![а-яіїєґ])/iu);
// „Mischt alle Zutaten“, „Jetzt viertelt ihr die Zwiebeln“, „Du schälst die Kartoffeln“: Mit der Endung „-en“ ist es ein Kochverb
const USE_PART = rx(`^(?:${NUM}|[Dd]ie [Hh]älfte|[Dd]en [Rr]est|[Ee]in (?:Drittel|Viertel|Teil)) (?:von (?:der|dem|den)|vom|der|des|davon) .*\\s\\p{Ll}{3,}(?:en|ern|eln)[.!]?$`, 'u'); // „1/3 von der Sauce als Marinade verwenden.“
const COOKING = rx(`^${DE_VERB}$`, 'iu');
const cooks = (verb) => COOKING.test(verb) && verb.replace(NO_VERB, '') !== '';
const ALL_OF_YOU = rx(/^(\p{Lu}\p{Ll}{2,}t)(?= \p{L})|[.!?] (\p{Lu}\p{Ll}{2,}t)(?= \p{L})|(?:^|[^\p{L}])(\p{L}{3,}t) ihr(?!\p{L})|(?:^|[^\p{L}])(?:ihr|du|man) (\p{Ll}{3,}t)(?!\p{L})/giu);
const youAllDo = (s) => [...s.matchAll(ALL_OF_YOU)].some((m) => {
  const w = m.slice(1).find(Boolean).toLowerCase();
  return !/^(?:geht|kommt|zieht|verwendet)$/.test(w) && [w.replace(/e?t$/, ''), w.replace(/s?t$/, '')].some((x) => cooks(`${x}en`) || (/e[lr]$/.test(x) && cooks(`${x}n`)));
});
// „Hacke die Zwiebeln“, „Raspel den Käse“, „Koch sie weich“. Ohne „die“ oder „den“ dahinter kann es eine Zutat sein: „Rolle
// Blätterteig“, „Hack vom Rind“
const DO_IT = rx(/(?:^|[.!?:;,] |(?:^|\s)(?:und|dann|danach|anschließend|nun|jetzt|zuerst|zunächst) )(?:(\p{L}{3,}e)(?= (?:mit|zu|nach|vor|in|auf|gut|fein|grob|kurz|nun|jetzt|\d))|(\p{L}{3,}))(?= (?:mit|zu|nach|vor|in|auf|gut|fein|grob|kurz|nun|jetzt|\d|den|die|das|alle[sn]?|beide[sn]?|es|sie|ihn|eine?n?|etwas|dein\p{L}*|diese\p{L}*|jede\p{L}*|dann)(?!\p{L}))/giu);
const LET_ME = rx(/(?:^|[.,!] |(?:^|\s)(?:und|dann) )(?:stich|brich|wirf|miss)(?= )|(?:^|[^\p{L}])schmeck(?:e|t|en)? (?:[^.!?]{2,80} )?ab(?!\p{L})/iu);
// „Сверху посыпал кунжутом“, „Лук обжарила“, ukrainisch „перетерла масу“: Erzählt jemand, was er getan hat, ist es auch ein Schritt
const AT_TABLE = /(?:^|[^а-яё])(?:муж|жена|сын|дочка|гости|себе|мне)(?![а-яё])/i; // „А мне положил поменьше“
const RU_PAST = rx(`(?:^|[^а-яіїєґё])(?:${byLetter('(?:по|об|за|при|в)сып(?:а)|(?:по|об|за|под|при)жар(?:и)|(?:по|на|раз|об|вы|от)рез(?:а)|(?:на|по|пере|про|раз)т[её]р|(?:с|пере|раз|по|за)меша|добави|(?:вы|по|с|за|раз|пере)ложи|(?:за|по|в|до|вы|под)ли|(?:с|от|за|про)вари|(?:за|ис|вы|под)п[её]к|взби|(?:по|за)соли|поперчи|(?:по|от|за)стави|(?:разо|подо|на)гре|(?:с|об|на)маза|(?:на|за)кры|замеси|раската|сформирова|(?:по|про)туши|(?:про|по|вы)мы|(?:по|о)чисти|(?:за|с|пере)верну|укра?си|процеди|осту[дж]и|охлади|раздели|соедини|замаринова|обваля|измельчи|(?:пере|про)крути|доба?ви|посипа|обсмажи|наріза|змаза|зміша|переміша|викла|пос?тави|запек|звари|засмажи')})(?:л[аио]?|ла|ло|ли)?(?![а-яіїєґё])`, 'iu');
const youDo = (s) => [...s.matchAll(DO_IT)].some((m) => {
  const w = (m[1] || m[2]).toLowerCase();
  const after = s.slice(m.index + m[0].length);
  if (!w.endsWith('e') && !/^ (?:den|die|das|alles?|es|sie|ihn|eine?n?|dein|diese)(?!\p{Ll}{3})/iu.test(after)) return false;
  const base = w.replace(/e$/, '');
  return cooks(`${base}en`) || (/e[lr]$/.test(base) && cooks(`${base}n`)) || (/[^aeiouäöü][lr]$/.test(base) && w !== base && cooks(`${base.slice(0, -1)}e${base.slice(-1)}n`));
});
const isAction = memo((s) => {
  const x = inner(s).replace(VERB_NOUN, ' ');
  return ACTION.test(x.replace(PURPOSE, ' ').replace(NO_VERB, ' ')) || PASSIVE.test(x) || USE_PART.test(x) || (/ du\b/i.test(x) && YOU_DO.test(x)) || youAllDo(x) || youDo(x) || LET_ME.test(x) || (/[а-я]/i.test(x) && (UK_DO.test(x) || (/л[аи]?(?![а-яіїєґё])|(?:т[её]р|п[её]к)(?![а-яіїєґё])/i.test(x) && !AT_TABLE.test(x) && RU_PAST.test(x)) || (/[іїєґ]/i.test(x) && UK_VERB.test(x))));
});
// Woran man eine Anweisung auch ohne Kochverb erkennt, und woran Sätze über das Video, den Kanal oder die App
const KITCHEN = rx(/(?:^|[^\p{L}])(?:\p{L}*(?:teig|ofen|pfanne|topf|schüssel|blech|masse|mischung|soße|sauce|creme|füllung|brühe|auflaufform|springform|deckel|mixer|kühlschrank|gefrier\p{L}*|hitze|flamme|backpapier)(?:e?[ns])?|oven|pan|pot|bowl|dough|batter|mixture|sauce|skillet|tray|dish|fridge|freezer|heat|lid|тест[оауе]\p{L}*|духовк\p{L}*|сковород\p{L}*|кастрюл\p{L}*|миск\p{L}*|форм[уеыа]\p{L}*|масс[уыа]|начинк\p{L}*|огн[ьея]\p{L}*|холодильник\p{L}*|крышк\p{L}*)(?!\p{L})/iu);
const SEE_VIDEO = /(?:\(|, ?| [–-] )(?:wie (?:das|es|man das) (?:genau )?(?:geht|funktioniert|aussieht|macht),? )?(?:siehe|s\.|vgl\.?|see|см\.?|смотри(?:те)?) (?:(?:das|mein|im|the|my|in the) )?(?:video|видео)\)?/giu;
const unshown = (text) => { const x = text.replace(AS_SHOWN, ' '); const y = x.replace(SEE_VIDEO, ' '); return words(y) > 1 ? y : x; };
const TALK = rx(/(?:^|[^\p{L}])(?:@[\w.]{3,}|\p{L}*videos?|\p{L}*kanals?|channels?|youtube\p{L}*|insta(?:gram\p{L}*)?|tiktok\p{L}*|facebook|pinterest|patreon|whatsapp|telegram|apps?|blog\p{L}*|website|webseite|homepage|shop|abos?|abonn\p{L}*|subscri\p{L}*|untertitel\p{L}*|subtitles?|glocke|glöckchen|klingel\p{L}*|bell|benachrichtigung\p{L}*|notifications?|kommentar\p{L}*|comments?|likes?|follower\p{L}*|community|rezepte|recipes|links?|видео\p{L}*|канал\p{L}*|подпис\p{L}*|колокольчик\p{L}*|комментари\p{L}*|лайк\p{L}*|субтитр\p{L}*|ссылк\p{L}*|блог\p{L}*|инстаграм\p{L}*|телеграм\p{L}*|рецепт(?:ы|ов|ами)|скидк\p{L}*|промокод\p{L}*|подар(?:ок|к\p{L}*|оч\p{L}*)|сертификат\p{L}*|сторис)(?!\p{L})/iu);
const IF_YOU_LIKE = rx(/(?:möchtest|möchtet|willst|wollt|want to|хочешь|хотите)(?!\p{L})/iu);
const HELLO = rx(/^i(?:’|')d love to (?:see|hear|know)|(?:^|\s)let (?:me|us) know(?! when)|(?:ich|wir) (?:freuen?|bedanken?) (?:mich|uns)(?!\p{L})|^(?:рассказываю|меня зовут|приветствую|(?:цель|задача) (?:моего |этого |нашего )?канала)(?!\p{L})|wir (?:bereiten|backen|kochen|machen|zaubern) (?:heute |euch )?eine?[nr]? (?:\p{L}+ ){0,2}(?:lecker|köstlich|saftig|fluffig|flauschig)\p{L}*|^(?:hallo|hi|hey|heute|today|сегодня|привет\p{L}*|буду рад\p{L}*|willkommen|welcome|entdeck\p{L}*|discover)(?!\p{L})|(?:in|with) (?:diesem|this|today['’]s|meinem|unserem) (?:\p{L}+ ){0,3}video|(?:в|на) (?:этом|моём|моем|нашем) (?:видео|канале|блоге)|zeig\p{L}* (?:wir|ich)(?!\p{L})|(?:wir|ich) zeig\p{L}*/iu);
const AS_SHOWN = /(?:nach )?(?:eurer|deiner|ihrer|eigener) wahl|nach (?:eurem|deinem|ihrem) (?:geschmack|belieben|gusto)|(?:of|to) your (?:choice|liking|taste)|(?:,? ?(?:so )?wie )?(?:hier )?im video(?: (?:gezeigt|zu sehen|oben))?|(?:as )?(?:shown |seen )?in the video(?: above)?|как (?:показано )?(?:на|в) видео/giu;
const MYSELF = rx(/(?:^|[^\p{L}])(?:ich|mich|mir|mein\p{L}*|i|my|me|я|мой|моя|мои|мо[её]\p{L}*|мне|меня)(?!\p{L})/giu);
const LIFE = rx(/(?:^|[^\p{L}])(?:war|hatte|wurde|führte|heiße|komme|bin|wohne|arbeite|erstellt|gegründet|tätig|leidenschaft|\p{L}*kanals?|familie|mutter|vater|oma|opa|mann|frau|kindern?|jahren?|kindheit|was|born|grew|family|mother|father|husband|wife|kids|years|channel|passion|живу|работаю|родилась|семь[яеюи]|мам[аеуы]|муж\p{L}*|дет(?:и|ей|ьми)|лет|канал\p{L}*)(?!\p{L})/giu);
const PERSONAL = rx(/(?:^|[^\p{L}])(?:ich|wir|mich|mir|uns|mein\p{L}*|unser\p{L}*|euch|eu(?:er|re)\p{L}*|i|my|we|our|us|я|мы|мне|мой|моя|моё|мои|наш\p{L}*|нам)(?!\p{L})/iu);
const TIMED = rx(/\d ?(?:min|std|stund|h(?!\p{L})|sek|hours?|hrs?|°|grad|мин|час|град|хв|годин|dakika|dk(?!\p{L})|saat|derece|or[ae](?!\p{L})|heure|hora|godz)/iu);
const NOISE = rx(/^[#@©®]|^\P{L}*anze[l|1]ge\P{L}*$|suchmaschine|(?:auf|in) (?:meine[mr]|unsere[mr]) (?:blog|website|webseite|homepage|seite|profil|bio)(?!\p{L})[^.!?]{0,40} (?:findest|findet|gibt|steht|kannst|könnt|ist)(?!\p{L})|(?:^|[^\p{L}])(?:zubereitung|anleitung|(?:den |der )?rest|schritte|приготовлени\p{L}*|процесс\p{L}*|method|instructions|steps|the rest) (?:\p{L}+ ){0,4}(?:im|in the|in this|на|в) (?:video|видео|reel)\P{L}*$|erfahr\p{L}* (?:hier|im video|mehr|jetzt)(?!\p{L})|(?:kostenlose[ns]?|gratis) (?:pdf|ratgeber|e-?book|kochbuch)|pdf-ratgeber|(?:laden sie sich|lade dir|ladet euch) (?:jetzt |hier |gleich )?(?:die|das|den|unser\p{L}*|mein\p{L}*) (?:kostenlos\p{L}* )?(?:app|e-?book|pdf|ratgeber)|(?:^|[/\s(])(?:imago|getty ?images|shutterstock|istock(?:photo)?|adobe ?stock|unsplash|pexels|pixabay|picture alliance)(?:$|[/\s).])|^(?:\P{L}*(?:kochen|backen|grillen|essen|genießen|schlemmen|lachen|leben|lieben|cook|bake|eat|enjoy|love|repeat|live|laugh)(?!\p{L})){3,}\P{L}*$|^(?:www\.)?(?:twitter|facebook|instagram|youtube|tiktok|pinterest|vk|ok|patreon|linktr|paypal|t)\.\p{L}{2,3}\/\S*$|^(?:мой|моя|наш|мои)\p{L}* (?:\p{L}+ )?(?:канал|дзен|сайт|блог|телеграм\p{L}*|инстаграм\p{L}*|страниц\p{L}*|группа)|(?:mit |mit\s?hilfe (?:von|einer) )ki (?:erstellt|generiert)|mit\s?hilfe (?:von|einer) ki(?!\p{L})|(?:сделано|создано|сгенерирован\p{L}*) (?:ии|нейросет)|^(?:читайте|смотрите|скачивайте|узнайте|станьте) (?!как |чтоб|за |что )|^скоро читатели|кешб[эе]к|cashback|дебетов\p{L}+ карт|кредитн\p{L}+ карт|kreditkarte|^итого ?:|^ставь(?:те)? ❤|давайте (?:готовить|начн\p{L}+)|portionsangaben passen|^so einfach wie (?:im|in dem) video|(?:nicht viel|nichts) zu erklären|^(?:музыка|музыкант|трек|композиция|исполнитель|music|musik|song|track|artist|künstler(?:in)?)\s*[:–-]|[\w.+-]+@[\w-]+\.\p{L}{2,}|^(?:kontakt|contact|business|kooperation(?:en|sanfragen)?|collabs?|сотрудничество|контакты)\P{L}*$|besucht? (?:mich|uns) (?:auf|bei|hier)|по вопросам (?:рекламы|сотрудничества)|^реклама|подпиш|^tags?:|^(?:heraus kommt|das ergebnis ist|the result is)(?!\p{L})|^(?:vielen |herzlichen |besten |lieben |großes? )?dank(?!\p{L})|^danke(?!\p{L})|^thank(?:s| you)(?!\p{L})|(?:большое |огромное )?спасибо (?:за|всем|что)|за просмотр|^став\p{L}+ (?:лайк|👍|палец)|^(?:лайк|like)\p{L}*\W*$|видео-?рецепт|смотрите (?:здесь|тут|видео)|понравилось видео|видео понравилось|поделись|оценивай|комментируй|(?:^|[^\p{L}])(?:licen[sc]ed?|lizenz\p{L}*|copyright|isrc|attribution|music (?:by|from|provided)|musik (?:von|by)|song:|musik:|music:)(?!\p{L})|creative commons|kevin macleod|incompetech|epidemic ?sound|royalty|(?:liebe|viele|herzliche) grüße|salud(?:it)?os|affiliate|verweis-?link|provision(?!\p{L})|fotoshow|fotostrecke|bildergalerie|https?:\/\/|www\.|guten? appetit|lass(?:t|e)?(?: es)? (?:euch|dir|es)(?: \p{L}+)? schmecken|viel (?:spaß|vergnügen|erfolg|freude)|folg(?:e|t|en) (?:mir|uns|für)|follow (?:me|us|for|along)|abonnier|subscribe|(?:zu |like |nicht |bitte )?liken|(?:für|noch) mehr rezepte|mehr rezepte|speicher\p{L}* (?:dir|euch|das|es|nicht)|unbedingt speichern|kommentar|comment|link in (?:der |meiner |my )?bio|(?:mit|with) (?:viel )?(?:liebe|love)(?: gekocht| kochen| gemacht)?\W*$|bon appétit|^(?:\d{1,2}[.)] )?enjoy\W*$|^\P{L}*(?:(?:find |get |see )?(?:the |my )|(?:das |die |den |mein\p{L}* ))?(?:full|complete|whole|printable|detailed|vollständige[nrs]?|ganze[ns]?|komplette[ns]?|ausführliche[ns]?) (?:\p{L}+ )?(?:method|recipe|instructions?|directions?|post|rezept|anleitung|zubereitung)(?!\p{L}).{0,30}(?:website|webseite|homepage|blog|(?:^|[^\p{L}])(?:bio|site|link))(?!\p{L})|character limit|приятного аппетита|подпис|сохран(?:ите|яй)|^\*?(?:anzeige|werbung)|^\P{L}*eigen(?:e )?\s?werbung|(?:^|[^\p{L}])music (?:courtesy|credit|used|licensed)|\*? ?amazon[- ]?links?|(?:mit|with) (?:einem )?(?:\(?\*\)? ?|stern(?:chen)? ?(?:\(\*\) )?)gekennzeichnet|(?:am |der |gleiche[nr]? |alte[nr]? )preis (?:ändert|bleibt)|(?:keine|keinerlei) (?:\p{L}+ )?(?:mehr|extra|zusatz)?-?kosten(?!los)|(?:rabatt)?codes? ?:? ?["“„]?[a-z]{3,}\d{1,3}(?!\p{L})|rabatt|discount|gutschein|buon appetito|afiyet olsun|smacznego|beğen(?:me|i|in)|yorum yap|takip et|abone ol|kaydet|segui(?:mi|teci)|salva (?:la|il|quest)|iscriviti|abonne-toi|abonnez|enregistre|sígueme|guarda (?:est|la)|suscríbete|obserwuj|zapisz/iu);
// Bildunterschriften auf Seiten: „Foto: Pixabay“, „… Источник: Magnific.com“
const CAPTION = rx(/©|(?:^|[^\p{L}])(?:фото|foto|photo|bild|источник|quelle|image)(?: (?:von|by|credit))?\s*:|shutterstock|getty ?images|istock(?:photo)?|unsplash|pixabay|fotodom|stock\.adobe/iu);
// „14 тыс. подписчиков“, „2 года назад“, „1K Aufrufe • 12 Jun 2021“: Zähler und Daten über einem Video
const COUNTER = rx(/^gefällt \d[\d.,]* ?mal\P{L}*$|^\P{L}*\d[\d.,\s]*(?:(?:тыс|млн|tsd|mio|mln|k|m)\.? ?)?(?:просмотр|подписчик|лайк|gefällt mir|mal geteilt|teilen(?!\p{L})|gestern \d|views?(?!\p{L})|likes?(?!\p{L})|shares?(?!\p{L})|subscribers?|followers?|aufrufe|abonnent)\p{L}*|^(?:\d+ )?(?:год|года|лет|месяц\p{L}*|недел\p{L}*|дн\p{L}*|день|час\p{L}*|минут\p{L}*) назад\P{L}*$|^vor (?:\d+|einem|einer) (?:tag|woche|monat|jahr|stunde|minute)\p{L}*\P{L}*$|^\d+ (?:day|week|month|year|hour|minute)s? ago\P{L}*$|^\d{1,2}\.? (?:jan|feb|mär|mar|apr|mai|may|ju[nl]|aug|sep|o[ck]t|nov|de[cz]|янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)\p{L}*\.? \d{4}(?!\d)/iu);
// „33gC | 14gF | 65gP“
const MACROS = rx(/^[^\p{L}\p{N}]*\d+(?:[.,]\d+)? ?g ?[A-Z](?:[^\p{L}]+\d+(?:[.,]\d+)? ?g ?[A-Z])+(?!\p{L})/u);
const POINTS = rx(/^\P{L}*\d.*(?:(?:entsprechen|entspricht)|(?:^|[^\p{L}])(?:\p{L}+[- ])?(?:punkten?|points?|smartpoints))\P{L}*$/iu); // „2,1 Miracle-Punkten“
// „Fat 4g“, „Eiweiß 20 g“: Erst mehrere davon untereinander sind Nährwerte, denn „Fett 50 g“ kann eine Zutat sein
const VALUES = [rx(/^\P{L}*(?:.{0,20}\d ?)?(?:kcal|kalorien|calories|cal|ккал|калори\p{L}*)(?!\p{L})/iu), rx(/^\P{L}*(?:protein|eiwei(?:ß|ss)|белк\p{L}*)\P{L}*\d/iu), rx(/^\P{L}*(?:net )?(?:kohlenhydrate|carbs?|carbohydrates|kh|углевод\p{L}*)\P{L}*\d/iu), rx(/^\P{L}*(?:fett|fats?|жир\p{L}*)\P{L}*\d/iu)];
const NUTRIENT = rx(/^\D{0,3}\d+(?:[.,]\d+)? ?(?:g|gr|gramm|kcal|г)? ?(?:k?cal|kj|kalorien|protein|eiweiß|kohlenhydrate|carbs?|carbohydrates|calories|kh|fett|fats?|ballaststoffe|fiber|ew|fe|fs|[kcef](?= *(?:\W|$))|белк\p{L}*|жир\p{L}*|углевод\p{L}*|ккал)(?!\p{L})|^(?:kcal|kalorien|calories|protein|eiweiß|kohlenhydrate|carbs?|carbohydrates|fett|fats?)\s*[:–-]|^(?:белки|жиры|углеводы|калорийность)\s*[:–-]?\s*\d|^(?:пищевая|энергетическая) (?:и энергетическая )?ценность|^(?:nährwerte?|brennwert)(?!\p{L})|^.{0,24}\d ?(?:kcal|kj|ккал)(?!\p{L}).{0,12}$/iu);

const ABBR = rx(/(?:^|[^\p{L}])(?:ca|min|std|sek|z|b|bzw|ggf|evtl|etc|inkl|nr|pck|stk|st|gr|geh|gestr|tl|el|msp|d|h|u|o|ä|usw|max|mind|approx|tbsp|tsp|oz|lb|vs|no|dr|мин|ч|ст|л|г|т|д|шт|гр|зуб)$/iu);
const words = (s) => s.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
// „Backen, Weihnachten, Advent, Plätzchen, …“: Suchbegriffe unter einem Video
const isTags = (s) => {
  const list = s.split(',').filter((x) => /\p{L}/u.test(x));
  if (list.length < 5 || /[.!?]\s/.test(s) || measuresIn(s).length || list.filter((x) => words(x) <= 4).length < list.length * 0.9) return false;
  const count = new Map();
  list.forEach((x) => new Set((fold(x).match(/\p{L}{5,}/gu) || []).map((w) => w.slice(0, 6))).forEach((w) => count.set(w, (count.get(w) || 0) + 1)));
  return list.length >= 9 || Math.max(0, ...count.values()) >= list.length / 2;
};
const isSentence = (s) => words(s) >= 12 || (words(s) >= 4 && /[.!?…][^\p{L}\p{N}]*$/u.test(s) && !(/\.\)?$/.test(s) && ABBR.test(s.replace(/\.\)?$/, ''))));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Größe der Backform: „20 x 20cm Form“, „Springform (Ø 24 oder 26 cm)“, „26er Springform“
const TIN_WORD = '(\\p{L}*(?:form|blech|pfannen|tortenring|backring|backrahmen)(?:größe)?|(?:springform |baking |cake |loaf |roasting )?(?:tin|pan|dish|tray)|форм[аеуы])(?!\\p{L})';
const TIN_SIZE = '(\\d{2}(?:[.,]\\d)?(?: ?(?:x|×|х|/|oder|or|или|bis|-|–) ?\\d{2})?) ?(?:-?cm|-?zentimeter|см|er)(?!\\p{L})';
const TINS = [rx(`${TIN_WORD}(?:[ ,(:–-]|mit|von|для \\p{L}+|for \\p{L}+|zum \\p{L}+|ca\\.?|etwa|about|около|примерно|Ø|∅|[OoØ](?= ?\\d)|durchmesser|д[іи]аметр\\p{L}*)*${TIN_SIZE}`, 'iu'), rx(`${TIN_SIZE}[ -]?(?:(?:große|runde|quadratische|round|square|deep)\\p{L}? )?${TIN_WORD}`, 'iu')];
function tinOf(text) {
  const after = text.match(TINS[0]);
  const m = after || text.match(TINS[1]);
  return m ? `${capital(after ? m[1] : m[2])} ${(after ? m[2] : m[1]).replace(/ ?[x×х] ?/, ' x ')} ${/см/i.test(m[0]) ? 'см' : 'cm'}` : '';
}
// Die erste Form, die in der Vorlage steht, sonst ''
export const tinIn = (src) => src.lines.map((l) => (/^(?:noise|tip)$/.test(l.kind) ? '' : tinOf(l.text))).find(Boolean) || '';

// Überschrift einer Zeile: { sec: Abschnitt, group: Name der Gruppe, rest: was hinter dem Doppelpunkt steht }
const FOR_TIN = rx(/^(?:für|for|для|на) (?:(?:eine?n?|one|an?|одну?|один|1) )?(?:(?:groß|klein|normal|rechteckig|rund|hoh|ganz)e[nrs]? |large |small )?(?:\p{L}*(?:blech|form|gläser|glas|topf|pfanne)|(?:baking |sheet |loaf |cake |roasting )?(?:tray|pan|tin|dish)|форм[уы]|против\p{L}+)$/iu);
const FIND_IT = rx(/\s(?:findest|findet|find|seht|siehst|bekommst|bekommt|steht|stehen|kommen|gibt[’']?s?|(?:sind|are|is|ist) (?:hier|unten|here|below)|you(?:['’]ll| will| can)? find|(?:вы )?найд\p{L}+|смотри\p{L}*)(?!\p{L}).*$/iu); // „Die Zutaten für die Plätzchen findest du gleich hier:“
const headingOf = memo((all) => { const h = heading(all); return h?.group ? { ...h, group: h.group.replace(/[^\p{L}\p{N})»“”"!?%]+$/u, '').replace(/^(\p{L}{4,}) (?:на (?:ваш|твой|свой|твій|свій) (?:вибір|выбор|вкус|смак)|nach (?:(?:eurer|deiner|ihrer|eigener) )?(?:wahl|geschmack|belieben)|(?:eurer|deiner|ihrer) wahl|of (?:your )?choice)$/iu, '$1') } : h; });
const BRAUCHEN = '(?:brauch|benötig|verwend|nehm|nimm|nutz)\\p{L}*';
const WHO = '(?:ich|du|ihr|wir|man|sie)';
const ANNOUNCE = rx(`^(?:(?:(?:alles,? )?was|das|dies|folgendes|dafür|dazu|hierfür|und|also) )*(?:${WHO} )?(?:(?:dafür|dazu|hierfür|noch|nur|alles|heute|hier) )*${BRAUCHEN}(?: ${WHO})?(?: (?:dafür|dazu|hierfür|nur|noch|heute|alles|hier))*$`
  + '|^(?:(?:das|was|alles,? was) )?(?:kommt|muss|gehört)(?: (?:da|hier|alles|noch))* (?:rein|hinein)$|^(?:hinein|rein) komm(?:t|en)$|^benötigt (?:wird|werden)$'
  + '|^(?:here(?:[’\']s| is) )?(?:what|all|everything|ingredients)? ?(?:do |that )?(?:i|we|you)(?:[’\']ll| will)? (?:need|used?)$|^для (?:этого|него|не[её]|приготовления)(?: (?:нам |вам )?(?:нужн[оы]|понадоб\\p{L}+|потреб\\p{L}+))?$|^(?:мы )?(?:бер[её]м|возьм[её]м|возьмите)$', 'iu');
// „Für den Teig brauchen wir:“, „Wir brauchen für den Teig:“
const NEED_FOR = rx(`^(?:und |also |jetzt )?(?:(für (?:den|die|das|unser\\p{L}*|mein\\p{L}*) \\p{L}[^:]{2,30}?) ${BRAUCHEN} ${WHO}|${WHO} ${BRAUCHEN} (für (?:den|die|das|unser\\p{L}*|mein\\p{L}*) \\p{L}[^:]{2,30}?))(?: (?:noch|nur|dann))?:\\P{L}*$`, 'iu');
// „Zubreitung“, „Ingridients“, „Ингридиенты“: Tippfehler in den üblichen Überschriften
const SPELLINGS = ['zutaten', 'ingredients', 'ингредиенты', 'інгредієнти', 'malzemeler', 'zubereitung', 'instructions', 'directions', 'preparation', 'приготовление', 'приготування'];
const typos = (a, b) => {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i += 1) row = row.reduce((all, x, k) => { all.push(k ? Math.min(row[k] + 1, all[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)) : i); return all; }, []);
  return row[b.length];
};
const spellCheck = (s) => {
  const [, word, tail] = s.match(/^(\p{L}{6,15})((?:\s*(?:[:(]|(?:für|for|для|на) ).*)?|\P{L}*)$/iu) || [];
  const w = word?.toLowerCase();
  if (!w || SPELLINGS.includes(w)) return s;
  const right = SPELLINGS.find((x) => x[0] === w[0] && typos(w, x) <= (x.length < 9 ? 1 : 2));
  return right ? `${word === word.toUpperCase() ? right.toUpperCase() : capital(right)}${tail}` : s;
};
const KIND_LINE = rx(/^(?:die )?((?:trocken|feucht|nass|flüssig)en? zutaten|(?:dry|wet|liquid) ingredients|(?:сухие|жидкие) ингредиенты)\s*(?::\s*(.*))?$/iu); // „Trockene Zutaten:“, „Wet Ingredients“
// Wörter, die nur allein in der Zeile eine Überschrift sind: „Ablauf“, „Los geht’s!“, „Состав:“
const LONE_START = /^(?:meng|malz|сост|ингр|что|das ist|drin|die (?:h|d|u)|der a|herst|durchf|umset|ablauf|proced|prep|how|шаги|процес|приступ|yap|und |jetzt|nun|dann|los|geht|so )/i;
const LONE_HEAD = [
  ['ingr', rx(/^(?:mengen(?:angaben)?|malzeme|состав|ингр|что взять|das ist (?:alles )?drin|drin (?:ist|sind))$/iu)],
  ['step', rx(/^(?:(?:die )?(?:herstellung|durchführung|umsetzung)|(?:der )?ablauf|procedure|prep|how to|шаги|процесс|приступаем|yapılış|und jetzt|(?:und |jetzt |nun |dann )?(?:los geht[’']?s|geht (?:es|[’']?s) los)|(?:und )?so mach(?:t|en|e)? (?:ihr|du|ich|wir|man)(?: es| das|[’']?s)?)$/iu)],
];
function heading(all) {
  const line = all.replace(/^(\P{L}*(?:to|for|für|zum|zur|для) [^;:]{2,40});$/iu, '$1:').replace(/: ?\((?:für )?(?:ca\.? ?)?\d+(?: ?[-–] ?\d+)? ?(?:portion|person|serving|stück|порци|персон)[^()]*\)\s*$/iu, ':'); // „Dressing: (2 Portionen)“
  const marked = /^##\s/.test(line);
  // „Z U T A T E N“ und Zeichen am Anfang wegnehmen
  const s = spellCheck(bare(line.replace(/^##\s+/, '').replace(/\s*https?:\/\/\S*\s*$/i, '')).replace(/(^|[^\p{L}])((?:\p{L} ){3,}\p{L})(?!\p{L})/gu, (_, a, b) => a + b.replace(/ /g, '')));
  if (!s || BUTTON.test(s) || (!marked && CAPTION.test(s))) return null;
  if (/[:?]\P{L}*$/u.test(s) && words(s) <= 8 && ANNOUNCE.test(s.replace(/\s*[:?]\P{L}*$/u, ''))) return { sec: 'ingr', group: '', rest: '' };
  const lone = s.length < 50 && LONE_START.test(s) && LONE_HEAD.find(([, re]) => re.test(s.replace(/\P{L}*$/u, '')));
  if (lone) return { sec: lone[0], group: '', rest: '' };
  const [, forPart, orPart] = (/(?:brauch|benötig|verwend|nehm|nimm|nutz).*:|(?:brauch|benötig|verwend|nehm|nimm|nutz).* für/i.test(s) && s.match(NEED_FOR)) || [];
  if (forPart || orPart) return { sec: 'ingr', group: capital(forPart || orPart), rest: '' };
  const [, dryWet, under] = s.match(KIND_LINE) || [];
  if (dryWet) return under && isAction(under) && !measuresIn(under).length ? null : { sec: 'ingr', group: capital(calmCaps(dryWet)), rest: under || '' };
  if (/^(?:außerdem|sonstiges|zusätzlich|дополнительно)$/iu.test(s)) return { sec: '', group: capital(s), rest: '' };
  if (/:\P{L}*$/u.test(s) && LAYER_HEAD.test(s)) return { sec: '', group: capital(s.replace(/\s*:\P{L}*$/u, '').replace(/^\d{1,2}[.)] (?=(?:слои|шари|schichten|layers))/iu, '')), rest: '' }; // „1 слой:“
  for (const [sec, re] of HEADING_RE) {
    const m = s.match(re);
    if (!m) continue;
    const colon = m[2].indexOf(':');
    const cut = colon >= 0 && (colon < 45 || colon === m[2].length - 1);
    const label = (cut ? m[2].slice(0, colon) : m[2]).trim().replace(sec === 'ingr' ? FIND_IT : /^$/, '');
    const rest = cut ? bare(m[2].slice(colon + 1)) : '';
    if (/wichtig$/iu.test(m[1]) && /\p{L}/u.test(m[2])) continue; // „Wichtig: Den Teig nicht kneten“ bleibt, wo es steht
    if (sec === 'step' && /^(?:und|&|and|,|\+) (?:zutaten|ingredients)/iu.test(m[2])) return { sec: 'mixed', group: '', rest: '' };
    if (sec === 'ingr' && rest && isAction(label) && isAction(rest) && !STARTS_WITH_NUM.test(rest)) return null; // „Zutaten vermengen: Mehl und Eier glatt rühren“ ist ein Schritt
    const shout = m[1] === m[1].toUpperCase() && m[1].length > 4;
    // „Zutaten in eine Schüssel geben“ ist ein Schritt: Hinter dem Wort darf ohne Doppelpunkt kaum etwas stehen
    if (!marked && colon < 0 && !/^\P{L}*$/u.test(label) && !/^(?:[(&/\d]|für |for |для |der |des |und |and )/iu.test(label)) {
      const ofDish = /zubereitung$/i.test(m[1]) && /^\p{Lu}[^.!?,:\d]*$/u.test(label) && words(label) <= 5; // „Zubereitung Pfeffi-Kuchen für Erwachsene“
      if (!shout && ((words(label) > 2 && !ofDish) || isAction(label) || /[.!?]$/.test(s))) continue;
      if (shout && words(label) > 3) return { sec, group: '', rest: label };
    }
    // „Ингредиенты для приготовления вкусного пирога с картофелем и курицей в духовке …“
    const longHead = sec === 'ingr' && /^(?:für|for|для) /iu.test(label) && words(s) <= 20 && !/[.!?]$/.test(s) && !isAction(label);
    if (isSentence(s) && colon < 0 && !longHead) continue;
    if (sec === 'ingr' && colon < 0 && FOR_SOME.test(label)) return { sec, group: '', rest: label };
    if (rest && isSentence(rest) && /^(?:in|auf|mit|aus|nach|on|with|into|в|на|с) /iu.test(label) && words(label) > 2 && !measuresIn(rest).length) continue; // „Zutaten in drei Bahnen darüber: eine Bahn mit Paprika …“
    const [, inside] = label.match(/^\(([^()]+)\)$/) || [];
    const clean = (inside && COMPONENT.test(inside) ? inside : label.replace(/\(.*?\)/g, ' ').replace(/(?:^|\s)(?:(?:für|for|на) (?:ca\.? ?|etwa )?\d+(?: ?[-–] ?\d+)?|pro|per|je) (?:portion|person|serving|stück|порци|персон)\p{L}*/iu, ' ')).replace(/[^\p{L}\p{N} &’',/-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s/&,-]+/, '').trim();
    const group = sec !== 'ingr' || FOR_TIN.test(clean) || HEADING_RE.some(([, x]) => x.test(clean)) || SMALL_WORDS.test(clean) || clean.length > 45 || !/\p{L}/u.test(clean) || /\d/.test(clean) || NO_GROUP.test(clean) || /^(?:und |and |& )/i.test(clean) ? '' : capital(clean);
    return { sec, group, rest };
  }
  const [, partName, inline] = s.match(/^(\p{L}[\p{L}&’' -]{1,30}?)[ -](?:zutaten|ingredients|ингредиенты)\s*:\s*(.*)$/iu) || []; // „PESTO INGREDIENTS: 3 garlic cloves, …“
  if (partName && words(partName) <= 4 && !/^(?:additional|extra|other|main|weitere|restliche|andere|sonstige|zusätzliche|все|другие)(?!\p{L})/iu.test(partName) && !isAction(partName) && !NO_GROUP.test(partName)) return { sec: 'ingr', group: capital(calmCaps(partName)), rest: inline, lead: true };
  if (marked) {
    const last = LAST_WORD_RE.find(([, re]) => re.test(s));
    const before = last && s.match(last[1])[1].trim();
    if (last && (/[:–-]$|[:–-] \p{L}{2,3}$/u.test(before) || !NOT_A_HEAD.test(before))) return { sec: last[0], group: '', rest: '' };
  }
  if (/https?:\/\//i.test(line)) return null; // „Сайт: https://…“
  if (/\.$/.test(s) && PURE_PART.test(s.slice(0, -1))) return { sec: '', group: capital(s.slice(0, -1)), rest: '' }; // „начинка.“
  if (FOR_N.test(s)) return { sec: 'ingr', group: '', rest: '' };
  if (SERVE.test(s) || /^\p{L}[\p{L} ]{2,50} için\s*:?$/iu.test(s)) return { sec: '', group: capital(s.replace(/\s*:$/, '')), rest: '' }; // auch „Sosu için“
  const have = YOU_NEED(s); // „Sooo, ihr braucht ca. 800 g entbeinte Hähnchenkeulen.“
  if (have && words(have[2]) <= 9 && !TIMED.test(have[2]) && !PORTIONS.test(have[2]) && !/^\P{L}*\p{L}*(?:zutat|ingredient|ding|sache|schritt|step|thing|ингредиент|продукт)/iu.test(have[2]) && parseIngredient(have[2]).name) return { sec: 'ingr', group: COMPONENT.test(have[1] || '') ? capital(have[1]) : '', rest: have[2] };
  const need = s.match(NEED);
  if (need && s.length < 60 && !/сколько|so ?viel|as much/iu.test(need[1])) return { sec: 'ingr', group: PART.test(need[1]) ? capital(need[1].trim()) : '', rest: '' };
  const name = s.replace(/\s*:[^\p{L}\p{N}]*$/u, '');
  const colon = name !== s;
  if (parseIngredient(marked ? name : spelled(name)).amount) return null; // „## One Pot Pasta“ ist eine Überschrift
  const part = colon && name.match(/^(?:rezept|recipe|рецепт)(?: (?:für|for))?(?: (?:die|den|das|the))? (.{3,30})$/iu);
  if (part && COMPONENT.test(part[1])) return { sec: '', group: capital(part[1]), rest: '' };
  const main = name.replace(/ ?\([^()]*\)/g, '').trim(); // „Zuckerguss (reicht für die Hälfte der Plätzchen):“
  if (colon && main !== name && words(name) > 6 && words(main) && words(main) <= 4 && !NO_GROUP.test(main)) return { sec: '', group: capital(main), rest: '' };
  if (!colon && FOR_SOME.test(name)) return null;
  if (words(name) > 6 || name.length > 60 || NO_GROUP.test(name) || isSentence(name)) return marked ? { sec: '', group: '', rest: '' } : null;
  if (colon || marked || (PART.test(name) && words(name) <= 5 && !isAction(name))) return { sec: '', group: capital(name.replace(/^\d{1,2}[.)] (?=\p{L})|[.\s]+$/gu, '')), rest: '' };
  return null;
}

// ---------- Vorlage in Zeilen teilen
// Endet hier wirklich ein Satz? „2 EL. Tomatenmark“ und „ca. Mitte“ nicht
const sentenceEnds = (text) => [...text.matchAll(/[.!?] +(?=\p{Lu})/gu)].some((m) => m[0][0] !== '.' || !ABBR.test(text.slice(0, m.index)));
function sentences(text) {
  const out = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?…]+[)”“"]?(?:\s+(?=[\p{Lu}\d„“"(])|(?=\p{Lu}\p{Ll}))/gu)) {
    const end = m.index + m[0].length;
    const head = text.slice(from, m.index);
    if (m[0][0] === '.' && (ABBR.test(head) || /(?:^|\s)\d+$/.test(head))) continue;
    if (!/\s$/.test(m[0]) && !/\p{Ll}{3}$/u.test(head)) continue; // „mischen.Den Teig“ ja, „Dr.Oetker“ nein
    if (head.lastIndexOf('(') > head.lastIndexOf(')') && !m[0].includes(')') && /^[^()]{0,160}\)/.test(text.slice(end))) continue; // mitten in einer Klammer
    out.push(text.slice(from, end).trim());
    from = end;
  }
  out.push(text.slice(from).trim());
  return out.filter(Boolean);
}
// „1- Den Ofen vorheizen“, „2-In die Form geben“: Hinter der Nummer steht ein Strich statt eines Punkts
const DASH_NO = /^\s*(\d{1,2}) ?[-–—] ?(?=\p{L})/u;
function dashNumbers(lines) {
  const at = [];
  lines.forEach((x, i) => { if (Number(x.match(DASH_NO)?.[1]) === at.length + 1) at.push(i); });
  const acts = at.filter((i) => isAction(lines[i].replace(DASH_NO, ''))).length;
  return at.length < 2 || acts < at.length * (at.length < 3 ? 1 : 0.6) ? lines : lines.map((x, i) => (at.includes(i) ? x.replace(DASH_NO, '$1. ') : x));
}
// „1. … 2. … 3. …“ in einer einzigen Zeile
function numbered(text) {
  const at = [];
  let from = 0;
  for (let n = 1; n <= 40; n += 1) {
    const m = rx(`(?:^|\\s)(?:${n}[.)]|(?:Schritt|Step|Шаг) ${n}(?!\\d)[.:)]?)\\s+(?=\\S)`).exec(text.slice(from));
    if (!m) break;
    at.push(from + m.index);
    from += m.index + m[0].length;
  }
  if (at.length < 2) return [text];
  return [text.slice(0, at[0]), ...at.map((a, i) => text.slice(a, at[i + 1]))].map((x) => x.trim()).filter(Boolean);
}
// Alles in einer Zeile: vor „INGREDIENTS“, „Zubereitung:“ und Ähnlichem trennen. In kurzen Zeilen nur nach einem Satzende
// oder einer Menge („Für die Zutaten:“ bleibt ganz)
const INLINE_HEAD = rx(`\\s(?=(?:${WORD.ingr}|${WORD.step})(?: [\\p{L}\\d &–-]{0,30})?:(?!//))`, 'giu');
const HAS_AMOUNT = when(/[\d½⅓⅔¼¾⅛]/, `${NUM} ?(?:${UNIT})(?!\\p{L})`);
// „Mix Dry Ingredients: In another bowl …“, „Die trockenen Zutaten: …“: Hier heißt ein Schritt so. „… Trockene Zutaten: 200 g Mehl …“ ist
// eine Überschrift, das erste Wort gehört dazu
const KIND_OF = '(?:(?:trocken|feucht|nass|flüssig|restlich|übrig|ander|weiter)e[nrs]?|dry|wet|other|additional|remaining|сухи[ех]|жидки[ех]|остальны[ех])';
const KIND_BEFORE = rx(`(?:^|\\s)${KIND_OF}$`, 'iu');
const KIND_HEAD = rx(`\\s(?=${KIND_OF} (?:zutaten|ingredients|ингредиенты):\\s*(?:ca\\. ?)?${NUM})`, 'giu');
const stepName = (line, at) => {
  const [, behind] = line.slice(at).match(/^\s(?:zutaten|ingredients|ингредиент)\p{L}*\s*:?\s*(.*)/iu) || [];
  if (behind === undefined) return false;
  const before = line.slice(0, at).split(/[.!?…:;]\s+/).pop();
  return KIND_BEFORE.test(before) || (words(before) <= 4 && isAction(before)) || (/(?:^|\s)(?:alle[nr]?|all|все|всех)$/iu.test(before) && !STARTS_WITH_NUM.test(behind));
};
const ENDS = (s) => /[.!?…)]$/.test(s) || !!HAS_AMOUNT(s);
const SHOUTED = /\s(?=(?:ZUTATEN|ZUBEREITUNG|ANLEITUNG|INGREDIENTS|INSTRUCTIONS|DIRECTIONS|METHOD|PREPARATION|ИНГРЕДИЕНТЫ|ПРИГОТОВЛЕНИЕ)\s)/g;
// Dasselbe ohne Doppelpunkt („… Zutaten 500 g Mehl … Zubereitung Den Ofen …“), Gruppen („… Für die Creme: …“) und Emojis,
// die früher einmal am Zeilenanfang standen
const BARE_HEAD = rx(`(^|\\s)(?:((?:Zutaten|Ingredients|Ингредиенты)(?: (?:für|for|на) \\d+(?: ?[-–] ?\\d+)? \\p{L}+)?)\\s+(?=(?:ca\\. ?)?${NUM})|(Zubereitung|Anleitung|Instructions|Directions|Method|Preparation|Приготовление)\\s+(?=[\\p{Lu}\\d]))`, 'gu');
const NOT_A_HEAD = /(?:^|\s)(?:der|die|das|den|dem|des|zur|zum|bei|und|für|vor|nach|mit|von|aus|the|for|and|your|my|with|of)$/iu;
const INLINE_PART = rx(/\s(?=(?:Für|For the|Для) \p{L}[\p{L} -]{2,40}:)/gu);
const ONE_WORD_PART = rx(`\\s(?!(?:Optional|Tipps?|Hinweis|Note|Ergibt|Portion(?:en)?|Person(?:en)?|Stück|Menge|Vorbereitung|\\p{L}*(?:[Zz]eit|dauer|temperatur)):)(\\p{Lu}[\\p{L}-]{2,20}:)(?=\\s+(?:ca\\. ?)?${NUM})`, 'gu');
// „• Творог — 500 г • Яйцо — 1 шт. … • Ваниль — 1 г Этот рецепт подойдёт тем, …“: Hinter der Menge fängt etwas Neues an
const DOTS = rx(/\s+[•·▪●◦‣]\s*(?=[\p{L}\d])/gu);
const BEHIND = rx(`^([^\\d]{2,60}[–—:-] ?(?:${ABOUT} ?)?${NUM}(?: ?[-–] ?${NUM})? ?(?:${UNIT})\\.?(?: ?\\([^()]{1,30}\\))?) (?=\\p{Lu}(?:.{20}|[^.]*:$))`, 'u');
function dotted(text) {
  const parts = text.split(DOTS);
  return parts.length < 4 || parts.slice(1).filter((x) => parseIngredient(x).amount).length < (parts.length - 1) * 0.6 ? text : parts.map((x, i) => (i ? `• ${x.replace(BEHIND, '$1\n')}` : x)).join('\n');
}
// In Texten ohne Zeilenumbrüche: „… для жарки Я рада приветствовать вас!“, „… 1 TL Salz Viel Spaß beim Nachkochen“
const NEW_LINE = /([^\s.!?:,;–—-]) (?=(?:Я (?:рад|буду|всегда|очень|люблю|покаж|готов|хочу)|Всем (?:привет|приятного)|Приятного аппетита|Подписывайтесь|Ставьте (?:лайк|❤)|Спасибо за|Viel Spaß|Guten Appetit|Folgt? mir|Lasst es euch|Enjoy!|(?:Credits?|Video|Foto|Musik|Music): |Follow (?:me|for)|Save (?:this|for)))/gu;
const DASHED = rx(`\\s[-–—*+]\\s+(?=(?:ca\\. ?)?(?:${NUM}|(?:eine? |a )?(?:prise|msp|messerspitze|schuss|spritzer|handvoll|bund|etwas|pinch|dash|handful|some|щепотка|щепотку|немного)\\.? \\p{L}))`, 'giu');
// „FOR THE GINGER SAUCE 1 bunch scallions 1 oz ginger“
const GLUED_PART = rx(`^((?:FOR THE|FOR|FÜR DIE|FÜR DEN|FÜR DAS|ДЛЯ) [\\p{Lu} -]{3,40} )(?=${NUM})`, 'u');
// „Serving – white rice“
const DISH_WITH = rx(/^\P{L}{0,3}((?:for |to )?(?:serving|serve)|zum servieren|dazu|для подачи) [–—-] (?=\p{L})([^.!?:]{3,60})\.?$/iu);
const EMOJI = '[\\u203c\\u2049\\u2600-\\u27bf\\u25a0-\\u25ff\\u2b00-\\u2bff\\u{1f000}-\\u{1faff}]';
const BEFORE_EMOJI = rx(`\\s*(${EMOJI}+)(?=\\s*[\\p{Lu}\\d½¼¾„“"(])`, 'gu');
const STARTS_WITH_NUM = rx(`^(?:${ABOUT} ?)?${NUM}`, 'iu');
// „je 1 TL Paprika, Majoran & Kümmel“, „1/4 tsp EACH: salt, pepper“ → eine Zeile für jede Zutat, sonst null
const LONE_ADJECTIVE = rx(`^${NUM} (?:rote|gelbe|grüne|orange|weiße|schwarze|braune|blaue|helle|dunkle|kleine|große|mittelgroße|getrocknete|frische)[rsn]?$`, 'u'); // „1 grüne, 1 rote Paprika“
const EACH_OF = when(rx(/(?:^|[\s,;(])(?:(?:je|jeweils|по) [\d½⅓⅔¼¾⅛]|[\d½⅓⅔¼¾⅛][\d.,/ ]*\p{L}{1,12}\.? (?:each|je)(?!\p{L}))/iu), `^(.*?)(?:^|[\\s,;(])(?:(?:je|jeweils|по) (${NUM} ?(?:${UNIT})\\.?)|(${NUM} ?(?:${UNIT})\\.?) (?:each|je)(?: of)?) ?:? (.+)$`, 'iu');
// „Свекла, морковь - по 2 шт.“, „salt and pepper, 1 tsp each“: Die Menge für alle steht am Ende
const EACH_LAST = when(rx(/(?:^|[^\p{L}])(?:по|je|jeweils|each)(?!\p{L})/iu), `^([^\\d():]{5,90}?)(?: ?[—–:-] ?|,? )(?:(?:по|je|jeweils) (${NUM}(?: ?[-–] ?${NUM})?(?: ?(?:${UNIT}))?\\.?)|(${NUM} ?(?:${UNIT})\\.?) (?:each|je))[.;,]?$`, 'iu');
function eachOf(text) {
  const end = EACH_LAST(text);
  const outer = (x) => x.replace(/ ?\([^()]*\)/g, ''); // Kommas in Klammern trennen nicht: „paprika (sweet, normal or smokey)“
  const all = end ? end[1].split(/ ?, ?(?:und |and |и )?(?![^()]*\))| (?:und|and|и|та|&|\+) (?![^()]*\))/iu) : [];
  if (all.length > 1 && all.every((x) => words(outer(x)) >= 1 && words(outer(x)) <= 4 && !isAction(x))) return ['', all.map((x) => `${end[2] || end[3]} ${bare(x)}`)];
  const m = EACH_OF(text);
  if (!m) return null;
  const names = m[4].replace(/,? plus (?:more|extra)(?!\p{L})[^,]*$/iu, '').split(/ ?, ?(?:und |and |и )?(?![^()]*\))| (?:und|and|и|&|\+) (?![^()]*\))/iu).map((x) => x.replace(/[.\s]+$/, ''));
  if (names.length < 2 || isAction(m[1]) || names.some((x) => !/\p{L}/u.test(x) || words(outer(x)) > 4 || /\d/.test(x) || isAction(x))) return null;
  const before = m[1].replace(/(?:[\s,;(]|sowie|und|and|и|&)+$/iu, '');
  return [before, names.map((x) => `${m[2] || m[3]} ${x}`)];
}
// „Knoblauchpulver, italienische Gewürze, Salz und Pfeffer“
// „Olivenöl, Salz, Pfeffer, geräucherte Paprika und Knoblauch für die Marinade.“
// „Kraut, Kartoffeln, Käse und vieles mehr.“ unter „Füllung nach Wahl:“
const AND_SO_ON = rx(/(?:,? (?:und|and|и|та|або|или|oder) (?:\p{L}+ )?(?:mehr|more|друг(?:ие|ое)|инш(?:е|их|і)|інш(?:е|их|і|ого)|др\.?|so weiter|что угодно)|,? (?:usw|etc|и т\. ?[дп])\.?|\.{3}|…)\P{L}*$/iu);
const ALSO = rx(/^\P{L}*(?:(?:а )?также|(?:а|и) ещ[её]|außerdem|dazu|sowie|(?:and )?also|plus)(?!\p{L})/iu); // „А также:“ mitten in der Liste
const nameList = (text) => { const list = bare(text).replace(AND_SO_ON, '').replace(/[.\s]+$/, '').split(/ ?, ?/); return list.length >= 3 && !/\d/.test(text) && list.every((x) => words(x) >= 1 && words(x) <= 3) && !isAction(text); };
const pantryList = (text) => { const list = text.replace(/ für (?:die|den|das) (?:marinade|so(?:ß|ss)e|sauce|dressing|salat|teig|füllung)\.?$/iu, '').split(/ ?, ?| (?:und|and|и|&) /iu); return list.length >= 3 && list.every((x) => words(x) >= 1 && words(x) <= 3) && list.filter((x) => PANTRY.test(x)).length >= list.length / 2; };
// „salt, paprika, cumin and oregano to taste.“ mit Punkt am Ende ist trotzdem eine Zutatenzeile
const seasoning = (text) => /(?:geschmack|belieben|taste|вкусу)\P{L}*$/iu.test(text) && words(text) <= 14 && PANTRY.test(text) && !isAction(text);
// „80 g Cornflakes, 1 EL Öl und 100 g Schokolade“ in einzelne Zutaten teilen, sonst null.
// Kommas in Zahlen (1,5 TL) und in Klammern trennen nicht.
// Nur wie etwas vorbereitet ist: „gewaschen“, „fein gehackt“
const ONLY_DONE = rx(/^(?:(?:sehr|fein|grob|klein|dünn|frisch|gut|finely|roughly|мелко|крупно|тонко) )*(?:in (?:\p{L}+ )?(?:würfeln?|würfelchen|stücken?|stückchen|scheiben|streifen|ringen?|spalten|röschen|cubes|pieces|slices|strips)(?: (?:geschnitten|gebrochen|gehackt|gezupft|geteilt))?|nach (?:geschmack|belieben)|vorgekocht|gekocht|gegart|gebraten|zerbröselt|zerkrümelt|zerdrückt|geröstet|gesiebt|ungesalzen|geschnitten|gehackt|gewürfelt|gerieben|geraspelt|gewaschen|gepresst|gemahlen|getrocknet|geschält|entkernt|abgetropft|halbiert|geviertelt|geschmolzen|püriert|aufgetaut|zimmerwarm|weich|kalt|warm|chopped|minced|diced|sliced|grated|peeled|melted|softened|halved|rinsed|drained|(?:washed|rinsed|patted|peeled)(?: and| &) (?:dry|dried|chopped|diced|sliced|cubed)|washed|cubed|shredded|crushed|beaten|sifted|toasted|thawed|нарезанн\p{L}+|измельч[её]нн\p{L}+|т[её]рт\p{L}+|очищенн\p{L}+|молот\p{L}+)$/iu);
// Ohne Zeilenumbruch hängt die nächste Zutat ohne Menge hinten dran: „0,5 ч. л. разрыхлителя Ванилин по вкусу“,
// „2 Esslöffel Dattelzucker Frischer Thymian“
const TWO_IN_ONE = [rx(`^(${NUM}.*\\p{Ll}) (\\p{Lu}\\p{L}+(?:(?: и | und | and |, )\\p{L}+)?,? (?:по вкусу|to taste|nach (?:geschmack|belieben))[.,]?)$`, 'u'), rx(`^(${NUM}[^,(]*\\p{Lu}\\p{L}{2,}) ((?:Frische[rsn]?|Prise|Etwas) \\p{Lu}.*)$`, 'u'),
  rx(`^(${NUM} (?:\\p{L}+ )?(?:${COUNTABLE})) ((?:salz|salt|соль|pfeffer|pepper|перец)(?!\\p{L}).*)$`, 'iu'), rx(`^(${NUM}[^,(]*\\p{L}{3}) ((?:salz|salt|соль)(?: ?(?:und|and|и|&|,) ?)(?:pfeffer|pepper|перец)(?!\\p{L}).*)$`, 'iu')]; // „3 Eier Salz“, „1 EL Öl Salz & Pfeffer“
const twoInOne = (x) => { const m = TWO_IN_ONE.map((re) => x.match(re)).find((y) => y && (/[а-яё]$/i.test(y[1]) || !/geschmack|belieben/i.test(y[2]) || PANTRY.test(y[2]))); return m ? [m[1], m[2]] : [x]; };
const PLUS_NEXT = when(/\+/, `^(.*[\\p{L})]) ?\\+ ?(\\p{L}[^+\\d]*\\p{L} ${NUM} ?(?:${UNIT})\\.?)$`, 'iu');
const DASH_NAME = rx(`((?:^|\\s)${NUM} ?(?:(?:${UNIT})\\.?)?) [–—-] (?=\\p{L})`, 'giu'); // „250г - творога 2 - яйца 60г - сметаны“
const noDashes = (text) => (STARTS_WITH_NUM.test(bare(text)) && /(?: [–—-] .*){3}/.test(text) && (text.match(DASH_NAME) || []).length >= 3 ? text.replace(DASH_NAME, '$1 ') : text);
// „…, Chili, Pfeffer und Olivenöl“
const LAST_TWO = /^(\p{L}[\p{L}-]+(?: \p{L}[\p{L}-]+)?) (?:und|and|и|та) (\p{L}[\p{L}-]+(?: \p{L}[\p{L}-]+)?)$/u;
function listItems(text) {
  const items = listOf(text);
  const m = items?.length > 3 && items[items.length - 1].match(LAST_TWO);
  return m ? [...items.slice(0, -1), m[1], m[2]] : items;
}
const PLUS_GLUED = when(/\p{L}\)? ?\+ ?[\d½⅓⅔¼¾⅛]/u, `([\\p{L})]) ?\\+ ?(?=${NUM} ?\\p{L})`, 'giu'); // „200g Kekse+100g Butter“
const NO_OWN_NAME = when(/^[\d½⅓⅔¼¾⅛].* (?:noch|extra|mehr|zusätzlich|more|ещ[её]|дополнительно|für|zum|zur|fürs|for|для|на)(?!\p{L})/iu, `^${NUM} ?(?:${UNIT})\\.? (?:(?:noch|extra|mehr|zusätzlich|more|ещ[её]|дополнительно)(?: (?:für|zum|zur|fürs|for|для|на) .*)?|(?:für|zum|zur|fürs|for|для|на) .*)$`, 'iu');
function listOf(line) {
  const text = PLUS_GLUED(line) ? line.replace(/([\p{L})]) ?\+ ?(?=[\d½⅓⅔¼¾⅛])/gu, '$1 + ') : line;
  const mark = /\S [•|] \S/.test(text) ? /[•|]/ : /[,;•|]/; // Trennen schon Punkte, gehören Kommas zur Zutat
  const parts = [];
  let from = 0;
  let open = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') open += 1;
    else if (text[i] === ')') open = Math.max(0, open - 1);
    else if (open) continue;
    else if (mark.test(text[i]) && !/\d,\d/.test(text.slice(i - 1, i + 2))) { parts.push(text.slice(from, i)); from = i + 1; } else if (text[i] === ' ') {
      const m = text.slice(i).match(/^ (?:und|sowie|and|и|та|plus|\+|&) /i);
      if (m && STARTS_WITH_NUM.test(text.slice(i + m[0].length))) { parts.push(text.slice(from, i)); from = i + m[0].length; }
    }
  }
  parts.push(text.slice(from));
  const items = parts.map((x) => x.replace(/^[\s–-]+|[.\s]+$/g, '')).filter(Boolean)
    .reduce((all, x) => { if (all.length && ONLY_DONE.test(x)) all[all.length - 1] += `, ${x}`; else if (all.length && NO_OWN_NAME(x)) all[all.length - 1] += ` + ${x}`; else all.push(x); return all; }, []) // „rote Linsen, gewaschen“, „… + 2 TL noch für die Soße“
    .map((x, i, all) => { const noun = LONE_ADJECTIVE.test(x) && all[i + 1]?.match(/^[^\p{L}]*\p{Ll}+e[rsn]? (\p{Lu}.*)$/u); return noun ? `${x} ${noun[1]}` : x; })
    .flatMap((x) => { const m = STARTS_WITH_NUM.test(x) && PLUS_NEXT(x); return m ? [m[1], m[2]] : [x]; }) // „10 g Salsa (…)+Olivenöl 20 ml“
    .flatMap((x) => { const more = splitAmounts(x); return !more[0] && more.length > 2 && !more.slice(1).some((y) => NO_OWN_NAME(y)) ? more.slice(1) : [x]; }) // „1 Bund Dill 2 Eier, 3 EL Öl“
    .flatMap((x, i, all) => { const m = /^(?:pfeffer|pepper|перец)/iu.test(all[i + 1] || '') && x.match(/^(\P{L}*\d.* \p{Lu}\p{L}{2,}) (salz|salt|соль)$/iu); return m ? [m[1], m[2]] : [x]; }) // „1 TL Ahornsirup Salz, Pfeffer“
    .flatMap(twoInOne);
  const core = (x) => (STARTS_WITH_NUM.test(x) ? x.replace(/ ?\([^()]*\)/g, '') : x); // was in Klammern steht, zählt bei einer Menge nicht mit
  if (items.length < 2 || items.some((x) => words(core(x)) > 9 || isAction(core(x)) || sentenceEnds(x) || /https?:/.test(x))) return null;
  const read = items.map((x) => ({ x: bare(x), ...parseIngredient(x) })).filter((i) => i.amount && /\p{L}/u.test(i.name));
  const amounts = read.filter((i) => STARTS_WITH_NUM.test(i.x) || /^(?:sowie |je |jeweils |по )/iu.test(i.x)).length;
  if (amounts === items.length || (amounts >= 2 && amounts >= items.length / 2)) return items;
  if (amounts && items.some((x) => SEASONS.test(bare(x))) && items.every((x) => SEASONS.test(bare(x)) || STARTS_WITH_NUM.test(bare(x)))) return items; // „Salz, Pfeffer und 50 g Apfelessig“
  if (read.length > 2 && read.length >= items.length * 0.7 && items.every((x) => words(core(x)) <= 5)) return items; // mal davor, mal dahinter
  // „творог 500 г, яйцо 1 шт., манка 3 ст. л.“: Die Menge steht hinter dem Namen
  const behind = read.filter((i) => i.unit && words(i.x) <= 6).length;
  return behind >= 3 && behind >= items.length * 0.6 ? items : null;
}
// „300g Nudeln Olivenöl 1 Zwiebel 2-3 EL Öl …“: ab drei Mengen hintereinander, ohne Komma dazwischen, ist es eine Liste
const AMOUNT_THEN = when(/^.{0,16}[\d½⅓⅔¼¾⅛]/, `^((?:${ABOUT} ?)?${NUM}(?: ?[-–] ?${NUM})? ?(?:${UNIT})\\.?)(?: (?=\\p{L})(.*))?$`, 'iu');
const AMOUNT_COMMA = when(/^.{0,16}[\d½⅓⅔¼¾⅛].{0,40}[,;]/, `^(?:${ABOUT} ?)?${NUM}(?: ?[-–] ?${NUM})? ?(?:${UNIT})\\.? ?[,;]`, 'iu');
// Zeilen in oder unter der Zutatenliste, die keine Zutat sind: „4 Stunden Gulasch“, „En Guete!“, „Gleiche Zutaten, nur mehr Wasser“
const NOT_LISTED = rx(/^\P{L}*\d+ ?порци\p{L}* ?=|^\P{L}*\d+ ?(?:порци|portion|serving|person|персон)\p{L}*\P{L}*$|^\P{L}*[\p{L}_]{3,}\d{2,}\P{L}*$|^\P{L}*\d[\d.,–-]* ?(?:min|std|stund|tage?(?!\p{L})|hours?|days?|час|дн)|!\P{L}*$|^\P{L}*(?:\p{L}+e[rsn]? )?(?:schnellkochtopf|auflaufform|(?:back|muffin)blech|\p{L}*(?:spring|kasten|muffin|tarte|back)form|mixer|stabmixer|pürierstab|nudelholz|spritzbeutel|(?:\p{L}+-)?ausstech\p{L}*(?: oder [\p{L}-]+)?|airfryer|heißluftfritteuse|waffeleisen|thermomix|holzspieße|schaschlikspieße|rolling pin|air fryer|baking (?:sheet|tray|dish)|loaf pan|slow cooker|backpapier|alufolie|frischhaltefolie|klarsichtfolie|zahnstocher|küchengarn|parchment(?: paper)?|cling film|foil|пергамент|фольга)\P{L}*$|(?:^|[^\p{L}])(?:zutaten|ingredients|ингредиент\p{L}*)(?!\p{L})/iu);
const LINKS_ON = /(?:,|(?:^|\s)(?:und|mit|oder|sowie|plus|aus|in|and|with|or|и|с|или))$/iu;
const IN_SPEECH = rx(/(?:^|[^\p{L}])(?:also|aber|ruhig|insgesamt|braucht (?:ihr|man)|(?:gebt|gibt|gib) (?:da|ihr|noch|dann))(?!\p{L})|\s(?:zur|zum|vom|von|für)$/iu); // „also gibt da ruhig 100 ml Öl zur …“
// „50 g hazelnut chocolate chopped Mix all the ingredients in a bowl“: Hier beginnt ohne Punkt davor eine Anweisung
const actionAt = (x) => { const m = [...x.matchAll(/[\p{Ll})] (?=\p{Lu}\p{Ll}+ )/gu)].find(({ index: at }) => words(x.slice(0, at + 1)) > 1 && !isAction(x.slice(0, at + 1)) && isAction(x.slice(at + 2))); return m ? m.index + 1 : -1; };
function gluedItems(text, least) {
  const [intro, ...parts] = splitAmounts(text).map((x) => x.replace(/(?:^|\s)[-–—*•\s]+$/, ''));
  const good = (x) => words(x) <= 9 && x.length <= 90 && !LINKS_ON.test(x) && !IN_SPEECH.test(x) && !isAction(x) && !sentenceEnds(x);
  // „Змішати сир 500 г, цукор 3 ст. л., …“ ist eine einzige Anweisung: Die Mengen stehen hinter den Namen
  if (intro && isAction(intro) && parts.filter((x) => AMOUNT_COMMA(x)).length >= parts.length / 2) return null;
  // „Mehl 500 g Zucker 200 g Eier 3 Stück“: Vor der ersten Menge steht ein Name, hinter der letzten keiner
  const tail = parts.length >= least && intro && words(intro) <= 3 && !/[.:!?]$/.test(intro) ? parts.map((x) => AMOUNT_THEN(x)) : [];
  if (tail.length && tail.every(Boolean) && !tail[tail.length - 1][2] && tail.slice(0, -1).every((m) => m[2] && words(m[2]) <= 4)) {
    return tail.map((m, i) => `${i ? tail[i - 1][2] : intro} ${m[1]}`);
  }
  const out = !intro ? [] : PURE_PART.test(intro) ? [`${intro}:`] : sentences(intro); // „Zutaten: Teig 250 g Mehl …“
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
    // „… 3 Tassen Wasser 200 °C Ober-/Unterhitze“, „… 40 g Butter 60 Minuten, in eine Form geben und …“: Mit der Temperatur oder Zeit beginnen die Schritte
    const tail = run[run.length - 1];
    const time = tail.search(/\s(?=\d{2,3} ?(?:°|Grad)|\d{1,3}(?: ?(?:[-–]|bis) ?\d{1,3})? ?(?:min(?:uten|\.)?|std\.?|stunden?|minutes?|hours?|минут\p{L}*|час\p{L}*)(?!\p{L})(?:\P{L}+\p{L}+){4})/iu);
    const act = actionAt(tail);
    const cook = act >= 0 && (time < 0 || act < time) ? act : time;
    out.push(...run.slice(0, -1).flatMap(twoInOne), ...sentences(cook < 0 ? tail : tail.slice(0, cook)).flatMap(twoInOne), ...(cook < 0 ? [] : [tail.slice(cook).trim()]));
    i += run.length;
  }
  if (rest) out.push(...sentences(rest.trim()));
  return found ? out : null;
}
// „Grudinka - 300 g. Pilze - 250 g. Zwiebel - 1 Stück. …“ in einer einzigen Zeile: Die Menge steht hinter dem Namen, sonst null
const TAILED = rx(`(\\p{L}[^\\d.;•|:–—-]{0,40}(?:-\\p{L}+)* ?[–—:-]+ ?(?:${ABOUT} ?)?${NUM}(?: ?[-–—] ?${NUM})? ?(?:${UNIT})(?!\\p{L})\\.?(?: ?\\([^()]{1,40}\\))?)[.,;]?(?=\\s|$)`, 'giu');
const LAST_AMOUNT = rx(`${NUM} ?(?:${UNIT})\\.?(?: ?\\([^()]{1,40}\\))?[.,;]?\\s*$`, 'iu');
// Dann beginnt der Text mit einem Namen, und nach den Mengen kommt ein Satzzeichen. „- 300 g Mehl - 200 g Zucker“ ist es nicht
function amountsLast(text) {
  const rest = text.replace(/^[^\d:]{0,60}:\s*/u, '');
  if ((rest.match(/[–—:-] ?(?:\p{L}{2,14}\.? ?|[~≈] ?)?[\d½⅓⅔¼¾⅛]/gu) || []).length < 3) return false;
  const hits = [...rest.matchAll(TAILED)];
  if (hits.length < 3 || /^[\s–—*+•-]*\d/u.test(rest) || isAction(hits.map((m) => m[0]).join(' '))) return false;
  return LAST_AMOUNT.test(rest) || hits.filter((m) => /[.,;]$/.test(m[0]) && /^\s*(?:\p{Lu}|$)/u.test(rest.slice(m.index + m[0].length))).length >= hits.length / 2;
}
const tailItems = (text) => (amountsLast(text)
  ? text.replace(TAILED, '$1\n').split('\n').flatMap((x) => x.split(/[.;,] +(?=\p{Lu})/u)).map((x) => x.replace(/^[\s.,;]+|[\s,;]+$/g, '')).filter((x) => /\p{L}/u.test(x)) : null);
// „Мука 1 стакан (130 гр) Сахар 250 гр Изюм по желанию Орехи 80 гр Выпекать …“, „Karotte - 1 Stück Joghurt - 50 g Blech 20 x 25 cm“: Hinter
// der letzten Zutat geht der Text weiter, sonst null. named: Auch in den Zeilen darüber steht der Name vor der Menge
const NAME_THEN = when(rx(`^\\p{L}[^\\d:;–—]{1,44}?(?: ?[–—:-]+ ?| )(?:(?:${ABOUT} ?)?[\\d¼-¾⅓-⅞]|по |немного|щепотка|nach |to taste|для |zum |zur |for )`, 'iu'), `^(\\p{L}[^\\d:;–—]{1,44}?)( ?[–—:-]+ ?| )(?:((?:${ABOUT} ?)?${NUM}(?: ?[-–—] ?${NUM})? ?(?:(?:${UNIT})(?!\\p{L})\\.?|\\p{L}{1,3}\\.)(?: ?\\([^()]{1,40}\\))?)|(${NUM})(?= \\p{L}|$)|(?:по вкусу|по желанию|немного|щепотка|nach (?:geschmack|belieben)|to taste|(?:для|zum|zur|for) \\p{L}+)(?= \\p{L}|$))[.,;]?(?=\\s|$)`, 'iu');
const NOT_FIRST = rx(/^(?:min|std|stunde|minute|hour|мин|час|град|grad|uhr|cm|см)\p{L}*(?!\p{L})/iu);
function nameFirst(text, named, again = true) {
  const out = [];
  let rest = text.replace(/^[\s.,;•–—-]+/, '');
  let amounts = 0;
  let dashes = 0;
  for (let m; (m = NAME_THEN(rest));) {
    const next = rest.slice(m[0].length).trim();
    const dash = /[–—:-]/.test(m[2]);
    if (words(m[1]) > 5 || NOT_FIRST.test(m[1]) || isAction(m[1]) || ((!dash || m[4]) && next && !/^\p{Lu}/u.test(next) && !/[,;]$/.test(m[0]))) break;
    if (!out.length && !(named && dash) && (PART.test(m[1]) || (named ? PURE_PART : COMPONENT).test(m[1]))) return null; // „Teig 500 g Mehl 3 Eier“
    amounts += m[3] || m[4] ? 1 : 0;
    dashes += dash ? 1 : 0;
    out.push(m[0].trim());
    rest = next;
  }
  if (out.length < 2 || amounts < (named ? 1 : 3) || (!named && dashes < amounts * 0.7)) return null;
  // „Schneller Hefezopf - 500g Mehl - 1 Würfel Hefe - 80g Zucker - 1 Ei. Alles …“: Hinter der letzten Menge steht noch ein Name
  const parts = !named && dashes === out.length ? (text.match(/^.*?\p{L}{2}[.!](?=\s|$)/u)?.[0] || text).split(/\s[-–—]\s/).slice(1) : [];
  if (parts.length > 2) {
    const names = parts.map((x) => { const { amount, name } = parseIngredient(x.replace(/[.!]$/, '')); return amount && name ? x.charAt(x.toLowerCase().lastIndexOf(name.toLowerCase())) : ''; });
    if (names.every(Boolean) && (/\p{Lu}/u.test(names[names.length - 1]) || names.filter((x) => /\p{Ll}/u.test(x)).length > names.length * 0.6)) return null;
  }
  // „Teig - 300 g Mehl - 200 g Zucker - 3 Eier“: Am Ende bleibt genau ein Name übrig, die Mengen stehen also davor
  if (!named && rest && words(rest) <= 4 && !/\d/.test(rest) && !isAction(rest) && !/^[\p{Lu} ]+$/u.test(rest)) return null;
  if (!rest) return out;
  // Dahinter kann die Liste noch einmal weitergehen: „… AUFGEHEN LASSEN 45 Minuten Schinken - 200 g Käse - 150 g …“
  for (const { index } of dashes && again ? [...rest.slice(0, 200).matchAll(/ (?=\p{L})/gu)] : []) {
    const more = nameFirst(rest.slice(index + 1), true, false);
    if (more?.filter((x) => NAME_THEN(x)?.[3] && /^[^\d]+[–—:-] ?\d/.test(x)).length >= 2) return [...out, ...sentences(rest.slice(0, index)), ...more];
  }
  return [...out, ...sentences(rest)];
}
// Liefert Absätze: Sätze desselben Absatzes (oder desselben nummerierten Schritts) stehen zusammen in einer Liste.
// flat: Der Text hat seine Zeilenumbrüche verloren, auch kurze Stücke können mehrere Zeilen sein.
// „… mit Rucola servieren. Guten Appetit!“: Der Gruß steht für sich
const WISH = rx(/^(.{15,}[.!)]) +((?:guten? appetit|viel spaß|lass(?:t|e)? es (?:euch|dir)|приятного аппетита|смачного|bon app[eé]tit)(?!\p{L}).{0,40})$/iu);
// „500g Mehl, 300ml Wasser, 1TL Salz; alles kneten, 1h gehen lassen“: Hinter der letzten Menge kommen die Schritte
function thenSteps(text) {
  if (text.length > 700) return null;
  for (const { index } of text.matchAll(/[;,](?= ?\p{L})/gu)) {
    const right = text.slice(index + 1).trim();
    if (!isAction(right.split(/[,;.]/)[0])) continue;
    const items = listItems(text.slice(0, index));
    return items?.length > 2 && items.filter((x) => STARTS_WITH_NUM.test(x)).length > 2 ? [...items, ...sentences(right)] : null;
  }
  return null;
}
function pieces(line, flat = false, named = false) {
  const link = line.match(/^(.*[^\s:]) (https?:\/\/\S+)$/);
  if (link && splitAmounts(link[1]).length > 1) return [...pieces(link[1], flat, named), [link[2]]]; // „Соль - щепотка https://…“
  const wish = line.length < 600 && line.match(WISH);
  if (wish && (splitAmounts(wish[1]).length > 2 || (line.length < 200 && isAction(wish[1])))) return [...pieces(wish[1], flat, named), [wish[2]]];
  if (NUTRIENT.test(bare(line)) || MACROS.test(line) || (line.length < 160 && CAPTION.test(line) && !measuresIn(line).length)) return [[line]];
  // „Zutaten für die Soße: 150 g Schokolade und 200 ml Sahne“
  const split = (text) => {
    const every = eachOf(text);
    if (every) return [...(every[0] ? split(every[0]) || [every[0]] : []), ...every[1]];
    const dish = text.match(DISH_WITH);
    if (dish) return [`${dish[1]}:`, ...(listItems(dish[2]) || [dish[2]])];
    const [, glued] = text.match(GLUED_PART) || [];
    const colon = text.indexOf(':');
    const head = glued || (colon > 0 && (colon < 60 || (colon < 120 && HEADING_RE[0][1].test(bare(text)))) ? text.slice(0, colon + 1) : '');
    const rest = noDashes(text.slice(head.length));
    const list = flat || glued || headingOf(head)?.sec === 'ingr';
    const items = eachOf(rest) || tailItems(rest) || listItems(rest) || thenSteps(rest) || nameFirst(rest, named || (list && !glued && !flat)) || gluedItems(rest, list ? 2 : 3);
    if (items) return [glued ? `${glued.trim()}:` : head, ...items].filter(Boolean);
    const [, loose, next] = rest.match(/^(\p{Lu}[^\d,;:]{2,30} (?:по вкусу|по желанию|немного|nach (?:Geschmack|Belieben)|to taste),?) (\p{Lu}\p{L}[^,;:]{2,40})$/u) || [];
    if (next && parseIngredient(next).amount) return [head, loose, next].filter(Boolean); // „Масло немного Вода 550 мл“
    // „Gewürze: 1/2 TL Salz & Pfeffer“
    const [name, only] = [bare(head).replace(/:$/, ''), parseIngredient(text.slice(head.length))];
    return name && only.amount && only.name && !isAction(text) && (EXTRA.test(name) || PART.test(name) || COMPONENT.test(name)) && words(text) <= 12 ? [head, text.slice(head.length).trim()] : null;
  };
  const long = flat || line.length >= 90;
  const inBracket = (at) => (line.slice(0, at).match(/\(/g) || []).length > (line.slice(0, at).match(/\)/g) || []).length && /\)/.test(line.slice(at));
  const cut = (gap, at) => (/\p{L}/u.test(line.slice(0, at)) && !inBracket(at) && !stepName(line, at) && !/(?:^|[.!?…:] *)(?:all|alles|das|here is|here['’]s)$/iu.test(line.slice(0, at)) && (long || ENDS(line.slice(0, at))) ? '\n' : gap);
  const heads = (line) => {
    let text = dotted(line).replace(NEW_LINE, '$1\n');
    const free = (all, at, to) => (NOT_A_HEAD.test(text.slice(0, at)) ? all : to);
    text = text.replace(KIND_HEAD, '\n').replace(BARE_HEAD, (all, gap, ingr, step, at) => free(all, at, `\n${ingr || step}:\n`)).replace(INLINE_PART, '\n').replace(BEFORE_EMOJI, '\n$1');
    text = text.replace(ONE_WORD_PART, (all, head, at) => (stepName(text, at) ? all : free(all, at, `\n${head}`)));
    // „10 – 15 Minuten“ ist ein Bereich, „… Mehl – 2 Eier“ eine Aufzählung
    const lists = (x) => [...x.matchAll(DASHED)].filter((m) => !/\d$/.test(x.slice(0, m.index)));
    return text.split('\n').map((x) => (lists(x).length > 1 && !amountsLast(x) && !nameFirst(x.replace(/^[^\d:–—-]{0,60}:\s*/, ''), named) ? x.replace(DASHED, (all, at) => (/\d$/.test(x.slice(0, at)) ? all : '\n')) : x)).join('\n');
  };
  const parts = (long ? heads(line) : /\d/.test(line) ? line.replace(NEW_LINE, '$1\n') : line).replace(INLINE_HEAD, cut).replace(SHOUTED, cut).split('\n').map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && !long && !/https?:/.test(line)) return [split(line) || [line]];
  return parts.flatMap((part) => { const list = split(part); return list ? [list] : numbered(part).map((p) => split(p) || sentences(p).flatMap((x) => split(x) || [x])); });
}

// ---------- Die Vorlage: nummerierte Zeilen, jede mit ihrer Rolle
// kind: head Überschrift · ingr Zutat · step Anweisung · tip Hinweis · noise Werbung und Hashtags · text alles andere
// para: Nummer des Absatzes · must: darf im fertigen Rezept nicht fehlen · block: Nummer der Zutatenliste (mehrere Rezepte oder Sprachen in einem Text)
// loose: stammt aus dem ganzen Seitentext, in dem auch Menüs und Kommentare stehen
const headWord = (s) => (/zutat|brauch|benötig/iu.test(s) ? 'de' : /[а-яё]/iu.test(s) ? 'ru' : 'en');
const ENDS_EMOJI = rx(`${EMOJI}\\s*$`, 'u');
const URL_ONLY = rx(/^[^\p{L}\d]*https?:\S+\s*$/iu);
const NUMBERED = /^(\d{1,2})[.):]\s/;
const BULLET = rx(`^(?:[•·▪*–—-]|${EMOJI})`, 'u');
const MORE = rx(/^\P{L}*(?:(?:zusätzliche|weitere|restliche|additional|other) |(?:außerdem|zusätzlich|dazu|ferner)(?: noch)? (?:brauch|benötig)|(?:ihr|du|wir|man|ich) (?:brauch|benötig)\p{L}* (?:außerdem|zusätzlich|noch|dazu)|also (?:you(?:['’]ll| will)? )?need|you(?:['’]ll| will)? also need|(?:ещ[её]|также|дополнительно) (?:вам |нам )?(?:понадоб|потреб|нужн)|(?:вам |нам )?(?:понадоб|потреб)\p{L}* (?:ещ[её]|также))/iu);
// „Außerdem benötigst du:“ → „Außerdem“
const moreGroup = (t) => capital(t.replace(/^\P{L}+|\s*:.*$/gu, '').replace(/^(?:ihr|du|wir|man|ich) (?:brauch|benötig)\p{L}* (?:noch )?(\p{L}+).*$/iu, '$1').replace(/^(außerdem|zusätzlich|dazu|ferner|ещ[её]|также|дополнительно) .*$/iu, '$1'));
const TOOLS = /zubehör|equipment|size|form|küchen|utensilien|tools|инвентарь/iu;
const VARIANT = rx(/(?:^|[^\p{L}])(?:alternativ|stattdessen|anstatt|anstelle|statt|ersatzweise|wahlweise|(?:kannst|könnt|kann) (?:du|ihr|man) (?:auch|gerne)|kann man (?:\p{L}+ )?weglassen|instead|alternatively|substitute|you can also|как вариант|вместо|можно (?:взять|заменить|использовать))(?!\p{L})/iu);
const RESULT = rx(/(?:получ(?:ается|ится|илось|аются|атся|ились|ило)|выход(?:ит|:)|ergibt|ergeben|reicht für|reichen für|makes(?: about)?|yields)\P{L}*(?:(?:около|примерно|где-то|ca\.?|etwa|ungefähr|about|around|insgesamt|bei mir) )*\d+(?: ?[-–] ?\d+)? (?!(?:min|std|stund|мин|час|hour|grad|градус))\p{L}{3,}/iu); // „Получается 5-6 сырников“
const SPICE_UP = /^[^:]*(?:würz|abschmeck|season|spice|garnier|garnish|topping|deko)[^:]*:/iu; // „Würzen mit: Salz, Pfeffer, Oregano“
const NAMED_LIST = /^[^:.\d]{3,40}: ?[^.:!?\d]+,[^.:!?\d]+(?:etc\.?|usw\.?|\.)?$/iu;
// „Масло для жарки (если нужно)“, „Mehl für die Arbeitsfläche“, auch nach einer Leerzeile unter der Liste
const FOR_USE = rx(/^\P{L}*(?:(?:etwas|ein wenig|noch|немного|some) )?\p{L}*(?:öl|butter|margarine|mehl|zucker|grieß|brösel|paniermehl|panko|stärke|schmalz|kakao|zimt|sesam|масл[оа]|мук[аи]|сахар\p{L}*|пудр[аы]|крахмал\p{L}*|сухари|кунжут|олія|борошно|oil|flour|sugar|starch|cocoa)(?: (?:noch|extra|zusätzlich|ещ[её]))?(?:,? ?\(?(?:для \p{L}+|чтобы \p{L}+|щоб \p{L}+|(?:zum|zur) \p{Lu}\p{L}+|für (?:die|das|den) \p{Lu}\p{L}+|for (?:frying|greasing|dusting|brushing|rolling|the pan)))(?: \p{L}+)?\)?(?: ?\([^()]*\))?[.,;]?\P{L}*$/iu);
// „Ober - Unterhitze.“, „Einschub: unten“, „Mittlere Schiene“ allein in der Zeile unter einem Schritt
const OVEN_SET = rx(/^\P{L}*(?:ober ?-? ?(?:\/|und|&)? ?-?unterhitze|umluft|heißluft|konvektion|конвекция|верх[- ]?низ|fan oven|convection|(?:einschub(?:höhe)?|einschubleiste|schiene)\s*:?\s*\p{L}+|(?:auf )?(?:der )?(?:untere|mittlere|obere|unterste)[nrs]? (?:schiene|einschubleiste))\P{L}*$/iu);
// Einstellungen am Thermomix: „5 Sek./Stufe 5“, „3 Min. Teigstufe“, „1 минуту колосок“
const TM_STEP = rx(/^\P{L}*\d[\d.,–-]* ?(?:sek|min|std|stund|сек|мин|sec|hour)\p{L}*\.?(?!\p{L}).{0,30}?(?:stufe|(?:^|[^\p{L}])st\.? ?\d|linkslauf|teigmodus|varoma|speed|колос(?:ок|ка)|скорост\p{L}*|скор\.? ?\d|обратн\p{L}+ ход|реверс)/iu);
const SPLASH = rx(/^(?:drizzle|sprinkle|splash|dash|squeeze|knob|top with)(?!\p{L})/iu);
// „Dazu passt Baguette“, „Hält sich im Kühlschrank 3 Tage“: ein Hinweis, kein Schritt
const GOES_WITH = rx(/^(?:dazu (?:passt|passen|schmeckt|schmecken)|(?:es |das |der \p{L}+ |die \p{L}+ )?(?:hält|halten) sich|(?:goes|pairs) (?:well|great|perfectly) with|keeps (?:for|in))(?!\p{L})/iu);
// „Gut salzen & pfeffern“ in der Zutatenliste
const SALT_IT = rx(/^\P{L}*(?:(?:gut|kräftig|nach geschmack|etwas|leicht|mit)\s+)?(?:salzen|pfeffern|würzen|salz|pfeffer)(?:\s*(?:&|und|\+|,)\s*(?:salzen|pfeffern|würzen|pfeffer|salz))*\P{L}*$/iu);
const PORTIONS = rx(/^\P{L}*(?:pro|per|je|für ein|für eine|на) (?:glas|schüssel|teller|form|blech|brot|person|portion|jar|bowl|порцию)\P{L}*$|^\P{L}*(?:für |for |на )?(?:(?:1|eine) (?:von|of|из) )?(?:ca\.? ?|etwa |about )?\d+(?: ?(?:[-–]|bis|to) ?\d+)? ?(?:portion(?:en)?|personen?|persons?|people|servings?|порци[йяи]|персон[ыа]?)\P{L}*$/iu);
const OTHER_AMOUNT = rx(/(?:^|[^\p{L}])(?:zutaten|mengen?|rezept) (?:\p{L}+ ){0,3}(?:durch (?:\d|zwei|drei|vier)|halbier|verdoppel|verdreifach)|^\P{L}*für (?:mehr|etwas) abwechslung(?!\p{L})/iu); // „Für eine Portion teilt ihr die Zutaten durch 3“
const KEEPS = rx(/(?:^|\s)(?:haltbar|halten sich|hält sich|хранится|хранятся)(?!\p{L})/iu); // „Im Kühlschrank 3 Tage haltbar.“
// „1 слой: картофель, майонез“, „2. Schicht: Salat“ unter der Zutatenliste: So wird der Salat geschichtet
const LAYER_WORD = '(?:(?:\\p{L}{1,2}|перв|втор|трет|четв[её]рт|пят|шест|седьм|верхн|нижн|последн|перш|друг|остан|erste|zweite|dritte|vierte|fünfte|sechste|letzte|ober|unter|first|second|third|fourth|fifth|last|top|bottom|final|next)\\p{L}* )?(?:слой|шар|schicht|layer)(?: ?(?:№ ?)?\\d{1,2})?';
const LAYER = rx(`^\\P{L}*${LAYER_WORD}\\s*[:–—-]\\s*(?=\\p{L})`, 'iu');
const LAYERS = rx(/^\P{L}*(?:слои|шари|schichten|layers)\s*:\s*\p{L}/iu);
const LAYER_HEAD = rx(`^\\P{L}*(?:${LAYER_WORD}|слои|шари|schichten|layers)\\s*:?\\P{L}*$`, 'iu');
// „1 слой:“ / „картофель“ / „майонез“ → eine Zeile
function joinLayers(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    let end = i + 1;
    if (LAYER_HEAD.test(rows[i].text)) while (rows[end] && (end === i + 1 || !rows[end].gap) && words(rows[end].text) <= 4 && !/[\d:]/.test(rows[end].text) && !headingOf(rows[end].text) && !isAction(rows[end].text)) end += 1;
    if (end - i < (/(?:слои|шари|schichten|layers)\P{L}*$/iu.test(rows[i].text) ? 3 : 2)) { out.push(rows[i]); continue; }
    out.push({ ...rows[i], text: `${rows[i].text.replace(/\s*:?\s*$/, '')}: ${rows.slice(i + 1, end).map((r) => bare(r.text)).join(', ')}` });
    i = end - 1;
  }
  return out;
}
const LOUD = (s) => /\p{Lu}{3}/u.test(s) && s === s.toUpperCase();
const SELF_MADE = rx(/^\P{L}*(?:mürbe|rühr|hefe|biskuit|brand|knet|nudel|haupt|vor|brüh|koch|spätzle)-?teig(?: (?:für|zum) (?:(?:die|den|das) )?\p{L}+)?\P{L}*$/iu); // „Blätterteig“ und „Pizzateig“ gibt es fertig
const ONLY_PART = rx(/^\P{L}*(?:marinade|toppings?|füllung|filling|belag|glasur|guss|frosting|начинка|маринад|топпинг|глазурь)\P{L}*$/iu);
const OWN_PART = /\p{L} (?:füllung|glasur|guss|belag|boden|teig|streusel|topping|filling|glaze|frosting|crust)$/iu; // „Weiße Schoko Glasur“
const PURE_PART = /^(?:teig|boden|füllung|belag|creme|glasur|guss|soße|sauce|dressing|marinade|streusel|toppings?|frosting|dough|crust|filling|glaze|тесто|тісто|начинка|крем|соус|глазурь|заправка|коржи?|основа|бисквит|пропитка|посыпка|broth|soup|suppe|бульон|суп|seasoning|garnish)$/iu; // „Teig“ über der ersten Zutat
// Womit unter dem Rezept einer Seite der Artikel weitergeht
const ARTICLE = rx(/^(?:warum|wieso|weshalb|welche[rsnm]?|wann|woher|was (?:passt|tun|ist|macht|kann)|wie (?:lange|viel|oft|kann|lager|bewahr|gesund|wird)|kann (?:ich|man)|darf|why|which|when|can (?:i|you)|how (?:long|do|to (?:store|serve|freeze|reheat))|what (?:to|is|makes|if)|почему|зачем|как(?:ой|ая|ие)|можно ли|сколько|как (?:хранить|подавать|выбрать)|с чем)(?!\p{L})|fehler|mistake|ошибк|variant|variation|abwandlung|konsistenz|troubleshoot|haltbar|aufbewahr|lagerung|einfrieren|storage|хранени|beilage|passt (?:gut |perfekt )?(?:zu|dazu)|dazu passt|serving suggestion|fazit|conclusion|faq|häufig|frequently|fragen|questions|вопрос|geschichte|herkunft|ursprung|history|история|польза|tipps|tricks|(?:^|\s)tips|совет|секрет|ähnliche|weitere|related|you may|похож|kommentar|comment|комментари|отзыв/iu);
const FOOD_VALUES = /химический состав|nährwert|kalorien|nutrition|ценность|калорийность|кбжу/iu;
const IN_PLACE_OF = rx(/^[^\p{L}(]*(?:oder|or|или|або|alternativ) (?=[\p{L}\d])/iu); // „oder Puderzucker (für den Zuckerguss)“
const optionOf = (l) => bare(l.text).replace(/[.,;]$/, '').replace(/^\p{Lu}/u, (c) => c.toLowerCase());
const ASIDE = rx(/^\P{L}*\([^()]*\)[.,;]?$/u); // eine Zeile ganz in Klammern
const TIP_LINE = /^(?:(?:mein |unser |kleiner |extra-?|profi-?)?tipps?|hinweis|tip|note|storage(?: info)?|to store|aufbewahrung|lagerung|haltbarkeit|совет|хранение)\s*[:!–-]/iu;
// „Sauce“ oder „Für obendrauf Streusel“ über Mengen ist ein Teil des Gerichts, auch ohne Doppelpunkt
const COMPONENT = rx(/(?:sauce|soße|sosse|salsa|dip|dressing|marinade|glasur|guss|topping|frosting|icing|glaze|füllung|filling|teig|dough|batter|boden|crust|belag|streusel|creme|crème|panade|breading|garnitur|beilage|(?:соус|тест|тіст|начинк|крем|глазур|маринад|заправк|посыпк|пропитк|корж|фарш)\p{L}{0,2})$/iu);
// „2 schnelle Auflauf-Rezepte“: eine Sammlung, dort beginnt mit „Zutaten, Tortellini-Auflauf“ das nächste Rezept
// „FALAFEL 2-3 Personen“ über lauter Mengen: Name und Portionen, „Zutaten“ steht nicht dabei
const DISH_FOR = rx(/^(\p{Lu}[\p{L}&’' -]{2,40}?),? ?\(?(?:(?:für|for|на|для) )?(?:ca\.? ?|etwa )?\d+(?: ?(?:[-–]|bis|to) ?\d+)? ?(?:[Pp]ers(?:on(?:en|s)?|\.)?|[Pp]ortion(?:en|s)?|[Ss]ervings?|[Pp]eople|PERSONEN|PORTIONEN|[Пп]орци\p{L}+|[Пп]ерсон\p{L}*)\)?\s*:?$/u);
const COLLECTION = rx(/(?:^|[^\p{L}\d])(?:[2-9]|1\d|zwei|drei|vier|fünf|sechs|sieben|two|three|four|five|две|три|четыре|пять) (?:[\p{L}-]+ ){0,3}[\p{L}-]*(?:rezepte|recipes|rezeptideen|gerichte|ideen|ideas|snacks|desserts|varianten|рецепт(?:а|ов)|способ(?:а|ов)|салатов|закусок|блюд|идей|вариантов)(?!\p{L})/iu);
function label(rows) {
  const lines = [];
  const collection = rows.slice(0, 8).some((r) => COLLECTION.test(r.text));
  let sec = '';
  let group = '';
  let block = 0;
  let listed = false; // schon Zutaten gesehen
  let cooked = false; // seit der letzten Zutatenliste schon Anweisungen gesehen
  let word = ''; // Sprache der letzten Überschrift über Zutaten
  let back = null; // Gruppe, die nach diesem Absatz wieder gilt
  let closed = false; // „Zubehör:“ statt Nährwerte: Mengen darunter sind keine Zutaten
  let over = false; // „Weitere Rezepte“ unter dem Rezept einer Seite: Auch die Überschriften darunter gehören nicht mehr dazu
  let acts = 0; // Anweisungen seit der letzten Überschrift über Zutaten
  let under = null; // Absatz der letzten Zeile „Schritt 1“
  let taught = false; // seitdem kam eine Überschrift wie „Zubereitung“
  let aside = null; // „Tipp: …“ mitten im Rezept: Was davor galt, geht danach weiter
  let done = { no: 0, mark: '' }; // Nummer und Zeichen der letzten Anweisung
  let bulb = -1; // Absatz, der mit 💡 beginnt
  const before = () => lines[lines.length - 1];
  const parsed = rows.map((r) => parseIngredient(r.text));
  // „Suppen (23)“ im Menü einer Seite ist keine Menge
  const teaser = (i) => !!rows[i].loose && !parsed[i]?.unit && /^\P{L}{0,3}\d/u.test(rows[i].text) && words(rows[i].text) <= 16 && COLLECTION.test(rows[i].text); // „10 классных способов приготовить курицу“
  const setting = (i) => !!rows[i] && !rows[i].loose && !rows[i].kind && TM_STEP.test(bare(rows[i].text)) && words(rows[i].text) <= 8 && !isAction(rows[i].text);
  const plainAmount = (i) => !!(parsed[i]?.amount && /\p{L}/u.test(parsed[i].name)) && !setting(i) && !COUNTER.test(rows[i].text) && !teaser(i) && !(RU_START.test(rows[i].text) && words(rows[i].text) >= 5) && rows[i].text.length <= 130 && !isSentence(rows[i].text) && !(rows[i].loose && /\p{L} ?\(\d+\)$/u.test(rows[i].text));
  // „• 8 Hähnchenschenkel mit Haut und Knochen.“, „600 g Fleisch, in große Würfel geschnitten und mit Salz gewürzt“: Zählt, was
  // vor dem ersten Komma und außerhalb der Klammern steht. Das gilt nur in einer Liste
  const longAmount = (i) => {
    if (!parsed[i]?.amount || !/\p{L}/u.test(parsed[i].name) || rows[i].text.length > 240) return false;
    const [x] = inner(rows[i].text).replace(/^(?:optional|evtl\.?|eventuell|außerdem|dazu|по желанию)\s*:\s*/iu, '').replace(/\([^()]*\)/g, ' ').split(/[,;]| (?:oder|or|или) | (?:that|which) (?:have|has|is|are|was|were)(?!\p{L})| [–-] (?=\p{L})/iu);
    return words(x) <= (parsed[i].unit && mark(i) ? 14 : 9) && !isAction(x) && !sentenceEnds(x) && (STARTS_WITH_NUM.test(x) || !!parsed[i].unit);
  };
  const counts = (i) => plainAmount(i) || (longAmount(i) && (sec === 'ingr' || (!rows[i].loose && [i - 1, i + 1].some((k) => plainAmount(k) || longAmount(k)))));
  const value = (i) => (rows[i] && words(rows[i].text) <= 5 ? VALUES.findIndex((re) => re.test(rows[i].text)) : -1);
  const values = rows.map((r, i) => value(i));
  const nutrient = (i) => !!rows[i] && (NUTRIENT.test(bare(rows[i].text)) || (values[i] >= 0 && new Set(values.slice(Math.max(0, i - 3), i + 4).filter((v) => v >= 0)).size >= 3));
  const heads = rows.map((r) => (r.kind ? null : headingOf(r.text)));
  const strange = rows.filter((r) => tongue(r.text)).length <= rows.length * 0.1; // Sprache, in der die App keine Anweisungen erkennt
  // „Öl (zum Schüssel einfetten)“ und „würzen mit: Salz, Pfeffer“ gehören noch zur Zutatenliste, wenn die Anweisungen erst
  // danach beginnen: unter einer eigenen Überschrift oder nach dem Ende der Aufzählung
  const sign = (i) => rows[i]?.text.match(BULLET)?.[0] || '';
  const mark = (i) => { const x = rows[i]?.text.match(BULLET)?.[0]; return x && !/[•·▪*–—-]/.test(x) ? 'emoji' : x; };
  // „HEFETEIG“, „ZIMTFÜLLUNG“, „BESTREICHEN“: Stehen mehrere große Wörter jeweils direkt über Mengen, sind es Überschriften
  const caps = rows.map((r, i) => !r.kind && !r.loose && !heads[i] && !mark(i) && LOUD(bare(r.text)) && words(r.text) <= 4 && !/[\d,.!?]/.test(bare(r.text)) && !!rows[i + 1] && !LOUD(bare(rows[i + 1].text)) && plainAmount(i + 1));
  if (caps.filter(Boolean).length > 1) caps.forEach((x, i) => { if (x && i) heads[i] = { sec: '', group: capital(calmCaps(bare(rows[i].text))), rest: '' }; });
  // „50 g Geschnetzeltes“ / „(Für die Marinade)“ / „2 EL Sojasauce“ / „400 ml Brühe“
  const framed = rows.map((r, i) => !r.kind && !r.loose && !heads[i] && /^\P{L}*\((?:Für|For|Для) (?:die |den |das |the )?\p{L}+(?: \p{L}+)?\):?$/u.test(r.text) && [1, 2, 3].every((k) => rows[i + k] && !rows[i + k].gap && plainAmount(i + k)));
  if (framed.filter(Boolean).length === 1) { const i = framed.indexOf(true); heads[i] = { sec: '', group: capital(rows[i].text.replace(/^\P{L}+|\P{L}+$/gu, '')), rest: '' }; }
  const stillList = (i) => {
    if (/^(?:step|mixed)$/.test(heads.find((h, k) => k > i && h?.sec)?.sec)) return true;
    if (!mark(i) || mark(i - 1) !== mark(i)) return false;
    let end = i;
    while (mark(end + 1) === mark(i)) end += 1;
    return rows.slice(end + 1, end + 4).some((r) => isAction(r.text));
  };
  // Zwischen „Ингредиенты“ und „Приготовление“ stehen auf manchen Seiten nur die Zutaten: Dann gehören auch die ohne Menge dazu
  const boxed = new Set();
  heads.forEach((h, i) => {
    if (h?.sec !== 'ingr' || !rows[i].loose) return;
    const size = heads.slice(i + 1, i + 46).findIndex((x) => x?.sec);
    const all = size < 4 || !/^(?:step|mixed)$/.test(heads[i + 1 + size].sec) ? [] : [...Array(size).keys()].map((k) => i + 1 + k);
    const tools = all.findIndex((k) => heads[k] && /zubehör|equipment|utensil|tools|items used|küchengerät|инвентарь|посуда/iu.test(rows[k].text));
    const list = tools < 0 ? all : all.slice(0, tools);
    if (list.filter((k) => plainAmount(k)).length >= Math.max(3, size * 0.4) && list.every((k) => words(rows[k].text) <= 12 && !BUTTON.test(bare(rows[k].text)) && !MENU.test(rows[k].text))) list.forEach((k) => { if (!/^(?:mit|with|so|hier|jetzt|auch|mehr|lesen|read|see|also|смотри\p{L}*|читай\p{L}*|также)(?!\p{L})/iu.test(bare(rows[k].text))) boxed.add(k); });
  });
  // „1. … 2. … 3. …“ sind die Schritte, auch ohne Kochwort. Stehen dort lauter Mengen, ist es die Zutatenliste
  const starred = parsed.some((x, i) => (!rows[i].loose || plainAmount(i) || boxed.has(i)) && /\p{L}\*/u.test(`${x.name} ${x.note}`)) || rows.some((r) => /\p{L}\*$/u.test(r.text) && !r.loose); // „chicken thighs*“: Die Erklärung steht ganz unten hinter einem Stern
  const STAR = /^[^\p{L}\p{N}*]*\*(?!\*)/u; // auch „🥛*стакан 200 мл“
  const footnote = (text) => starred && STAR.test(text) && rows.filter((r) => STAR.test(r.text)).length <= 2;
  const inOrder = new Set();
  const no = rows.map((r) => (r.kind || r.loose ? 0 : Number(bare(r.text).match(/^(\d{1,2})[.):] ?(?=\p{L}|\d+ )/u)?.[1] || 0)));
  no.forEach((n, i) => {
    if (n !== 1) return;
    const run = [i];
    let at = 1;
    for (let k = i + 1; k < rows.length && k - run[run.length - 1] <= 8; k += 1) if (no[k] > at && no[k] <= at + 2) { run.push(k); at = no[k]; } else if (no[k] === 1) break;
    const acts = run.filter((k) => isAction(rows[k].text) || TIMED.test(rows[k].text) || (strange && run.length > 2 && isSentence(rows[k].text)));
    if (run.length >= 2 && acts.length >= run.length / 2 && run.filter((k) => plainAmount(k) && !acts.includes(k)).length <= run.length / 3) run.forEach((k) => inOrder.add(k));
  });
  // Keine Überschrift „Zutaten“, aber eine Aufzählung mit Mengen zwischen Einleitung und „Zubereitung:“
  const stepsAt = heads.findIndex((h) => h?.sec === 'step');
  const from = stepsAt < 3 || heads.some((h) => h?.sec === 'ingr') ? -1 : rows.findIndex((r, i) => i < stepsAt && !r.loose && !r.kind && !!mark(i) && plainAmount(i));
  const opens = from >= 0 && rows.slice(from, stepsAt).filter((r, k) => mark(from + k) === mark(from)).length >= 3 ? from : -1;
  // „Delicate OREO Cheesecake in 30 minutes“, „Just melts in your mouth“ und gleich darunter der Link zum anderen Video
  const linked = new Set();
  rows.forEach((r, i) => {
    if (r.kind || r.loose || !URL_ONLY.test(r.text) || r.gap) return;
    let from = i - 1;
    while (from > 0 && !rows[from].gap && i - from < 4) from -= 1;
    if (i - from > 1 && rows[from]?.gap && !rows.slice(from, i).some((x, k) => x.kind || counts(from + k) || heads[from + k]?.sec || words(x.text) > 12 || NUMBERED.test(bare(x.text)) || (isSentence(x.text) && isAction(x.text)))) for (let k = from; k < i; k += 1) linked.add(k);
  });
  // „1. Creme herstellen“ / „Sahne in eine Schüssel geben. …“ / „2. Mandeln rösten“: Steht unter fast jeder Nummer ein Absatz, sind es Überschriften
  const numbers = rows.map((r, i) => i).filter((i) => !rows[i].kind && !rows[i].loose && NUMBERED.test(bare(rows[i].text)));
  const titled = new Set(numbers.filter((i) => { const [t, under] = [bare(rows[i].text), rows[i + 1]]; return words(t) <= 6 && !/[.!]$/.test(t) && !TIMED.test(t) && !!under && !under.gap && !NUMBERED.test(bare(under.text)) && !heads[i + 1] && /[.!)]$/.test(bare(under.text)); }));
  if (titled.size < 3 || titled.size < numbers.length * 0.8) titled.clear();
  const layer = (i) => !!rows[i] && !rows[i].kind && !rows[i].loose && LAYER.test(rows[i].text);
  rows.forEach((r, i) => {
    if (!((layer(i) && [i - 2, i - 1, i + 1, i + 2].some(layer)) || (!r.kind && !r.loose && LAYERS.test(r.text))) || !rows.slice(0, i).some((x, k) => plainAmount(k) && !layer(k))) return;
    inOrder.add(i);
    heads[i] = null;
  });
  // „- Крабовые палочки“ / „- Огурцы“ über „Заправка:“ mit eigenen Mengen: Zutaten, auch ohne Mengen und ohne Überschrift
  const opening = new Set();
  const part1 = heads.findIndex(Boolean);
  if (part1 > 1 && !heads[part1].sec && !heads[part1].rest && (COMPONENT.test(heads[part1].group) || PART.test(heads[part1].group)) && (counts(part1 + 1) || counts(part1 + 2))) {
    let k = part1 - 1;
    for (; k >= 0 && !!mark(k) && mark(k) === mark(part1 - 1) && words(rows[k].text) <= 4 && !/[\d!?:…#@]/.test(rows[k].text) && !isAction(rows[k].text) && !CHATTY.test(bare(rows[k].text)) && !EMPTY_WORDS.test(fold(bare(rows[k].text))); k -= 1) opening.add(k);
    if (opening.size < 2 || rows.slice(0, k + 1).some((r, j) => counts(j))) opening.clear();
  }
  // Wovon die Liste handelt: Damit lässt sich „Lachs und Spinat in die Form“ als Anweisung erkennen
  const food = letters(parsed.filter((x, i) => rows[i].kind === 'ingr' || plainAmount(i)).map((x) => x.name).join(' '));
  const aboutFood = (s) => (fold(s).match(/\p{L}{4,}/gu) || []).some((w) => !STEM_SKIP.test(w) && food.includes(w.slice(0, Math.max(5, w.length - 2))));
  // Sätze über das Video, den Kanal oder sich selbst stehen oft zwischen oder unter den Schritten
  // „Mein lieber Vater, Küchenmeister und Gastronom, führte über 35 Jahre …“
  const isStory = (text) => words(text) >= 15 && (text.match(MYSELF) || []).length >= 2 && (text.match(LIFE) || []).length >= 2 && !KITCHEN.test(text) && !TIMED.test(text) && !measuresIn(text).length;
  const isTalk = (text) => {
    const x = unshown(text);
    if (HELLO.test(x) || isStory(x) || (IF_YOU_LIKE.test(x) && !((TIMED.test(x) || KITCHEN.test(x)) && isAction(x)))) return true;
    if (KITCHEN.test(x) || TIMED.test(x) || (/\d/.test(x) && isAction(x) && measuresIn(x).length) || !(TALK.test(x) || RECIPE_WORD.test(x) || PERSONAL.test(x))) return false;
    return !aboutFood(x) || (!PERSONAL.test(x) && !isAction(x));
  };
  // Nach „Tipp: Nicht zu lange kneten.“ geht es mit „3. …“, der nächsten Anweisung oder der nächsten Menge weiter
  const goesOn = (i) => {
    const t = bare(rows[i].text);
    if (!cooked) return plainAmount(i) && (aside.whole || (block > 0 && plainAmount(i + 1) && !lines.some((l) => l.kind === 'ingr' && l.block === block)));
    if (done.no) return Number(t.match(NUMBERED)?.[1]) === done.no + 1;
    return (aside.whole && isAction(t) && !VARIANT.test(t)) || (!!done.mark && sign(i) === done.mark);
  };
  rows.map((r, i) => i).filter((i) => rows[i].gap && !rows[i].loose && !rows[i].kind && !heads[i] && !counts(i) && rows[i - 1]?.gap && rows[i + 1]?.gap && counts(i - 1) && counts(i + 1)).forEach((i) => { rows[i] = { ...rows[i], gap: false }; });
  rows.forEach((row, i) => {
    const t = bare(row.text);
    if (i === opens && !sec) sec = 'ingr';
    if (heads[i] && !STEP_NO.test(t)) under = null;
    const add = (text, kind, more = {}) => lines.push({ n: lines.length + 1, text, kind, group, block, para: (kind === 'step' ? under : null) ?? row.para ?? i, gap: !!row.gap, loose: !!row.loose, must: false, ...more });
    if (back && (back.mark ? mark(i) === back.mark : back.para !== row.para)) { group = back.group; back = null; }
    if (row.kind) { // aus dem Rezept-Block der Seite
      if ((row.kind === 'step' && META.test(t) && words(t) <= 6) || (row.kind === 'ingr' && !parsed[i]?.amount && TOOLS.test(t) && headingOf(row.text)?.sec === 'end')) { add(row.text, 'text'); return; } // „Wartezeit ca. 48 Stunden“
      if (row.kind === 'ingr' && !block) block = 1;
      listed = true;
      group = row.group || '';
      sec = '';
      add(row.text, row.kind, row.kind === 'ingr' ? { must: true, sure: true, item: parsed[i] } : { must: row.kind === 'step' && (isAction(t) || TIMED.test(t) || (words(t) >= 3 && !NOISE.test(t))) });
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
    if (STEP_NO.test(t)) { add(row.text, 'head'); under = row.para ?? i; return; } // „Schritt 1“: Die Sätze darunter gehören zusammen
    const next = rows[i + 1];
    if (!heads[i] && !row.loose && heads[i + 1]?.sec === 'ingr' && NEXT_DISH.test(t) && words(t) <= 8 && !isAction(t) && !TIMED.test(t)) { add(row.text, 'text'); return; }
    let h = heads[i];
    if (!heads[i]?.sec && !row.loose && !mark(i) && DISH_FOR.test(t) && words(t) <= 7 && !isAction(t) && (!listed || row.gap) && [1, 2, 3, 4].filter((k) => counts(i + k) && !inOrder.has(i + k)).length >= 3) {
      // Ohne Schritte dazwischen ist „Kartoffelpüree (für 2 Personen)“ die Beilage, danach ein eigenes Gericht
      const side = !cooked && lines.some((l) => l.kind === 'ingr' && l.block === block);
      if (!side) block += 1;
      sec = 'ingr';
      group = side ? capital(t.match(DISH_FOR)[1].replace(/[\s(:,-]+$/, '')) : '';
      cooked = false;
      acts = 0;
      taught = false;
      aside = null;
      closed = false;
      add(row.text, side ? 'head' : 'text');
      return;
    }
    // „REZEPT:“ gleich über den Mengen
    if (!h?.sec && !listed && !row.loose && /:\P{L}*$/u.test(t) && RECIPE_HEAD.test(t) && words(t) <= 4 && (counts(i + 1) || (counts(i + 3) && !heads[i + 1] && words(rows[i + 1].text) <= 4 && !isAction(rows[i + 1].text) && !/[!?.:]$/.test(bare(rows[i + 1].text).replace(/(\d ?\p{L}{1,3})\.$/u, '$1')))) && counts(i + 2) && !heads.some((x) => x?.sec === 'ingr')) h = { sec: 'ingr', group: '', rest: '' };
    // „Recipe:“ unter den Zutaten: Jetzt kommen die Anweisungen
    if (!h && listed && !cooked && !row.loose && /:\P{L}*$/u.test(t) && RECIPE_HEAD.test(t) && words(t) <= 4 && next && isAction(next.text) && !counts(i + 1)) h = { sec: 'step', group: '', rest: '' };
    // „In diesem Blog erwarten dich:“ unter den Zutaten: Was dann kommt, gehört nicht mehr zur Liste
    if (listed && !row.loose && !h?.sec && /:\P{L}*$/u.test(t) && !PART.test(t) && !(h?.group && COMPONENT.test(h.group)) && (NO_GROUP.test(t) || CHATTY.test(t) || TALK.test(t)) && !ALSO.test(t) && !counts(i + 1) && !counts(i + 2)) {
      sec = 'end';
      closed = true;
      group = '';
      add(row.text, 'text');
      return;
    }
    // Steht „Zutaten:“ aus Versehen auch über den Anweisungen, sind es die Schritte
    if (h?.sec === 'ingr' && !h.rest && listed && next && isSentence(next.text) && isAction(next.text) && ![1, 2, 3].some((k) => counts(i + k))) h = { sec: 'step', group: '', rest: '' };
    if (h?.sec === 'step' && !h.rest && !listed && !row.loose && counts(i + 1) && counts(i + 2) && !isAction(rows[i + 1].text) && !isAction(rows[i + 2].text)) h = { sec: 'ingr', group: '', rest: '' }; // „How to make Tiramisu“ über lauter Mengen
    const marked = /^##\s/.test(row.text);
    // „1. Den Teig vorbereiten“ über einem eigenen Absatz mit Anweisungen ist eine Überschrift, kein Schritt
    const sub = (sec === 'step' && titled.has(i)) || (sec === 'step' && NUMBERED.test(t) && !(before()?.kind === 'step' && NUMBERED.test(bare(before().text)) && !row.gap) && !TIMED.test(t) && !/[.!]$/.test(t) && words(t) <= 7 && next && !NUMBERED.test(bare(next.text)) && !TIP_LINE.test(bare(next.text))
      && ((heads[i + 1] && !heads[i + 1].rest) || (words(next.text) > 6 && isAction(next.text))));
    let { text } = row;
    if (h?.lead && !listed && !COMPONENT.test(h.group) && !PURE_PART.test(h.group)) h = { ...h, group: '' }; // „Lasagne Zutaten:“ ist das ganze Gericht
    if (h || sub) {
      if (h?.sec === 'ingr') {
        // „Zutaten“ und gleich danach „Zutaten für die Füllung“ gehören zusammen, „Zutaten“ und „Ingredients“ sind zwei Fassungen.
        // Auch nach einem einzelnen Satz oder der Zubereitung des Teigs geht es mit „Zutaten für die Creme“ weiter
        const own = lines.filter((l) => l.kind === 'ingr' && l.block === block);
        const same = !cooked && !h.group && !row.gap && own.length > 0 && own.length < 3 && parsed[i + 1]?.amount && !own.some((l) => l.item.amount === parsed[i + 1].amount);
        const now = same ? word : headWord(t);
        if (same) h = { ...h, group };
        const more = !cooked && MORE.test(t); // „Weitere Zutaten“ setzen die Liste fort
        const known = !!h.group && lines.some((l) => l.block === block && l.group === h.group);
        const goesOn = !cooked || (!!h.group && !known && !(collection && DISH_TAG.test(h.group)) && ((!taught && acts <= 2) || COMPONENT.test(h.group)));
        if ((!block && !(more && own.length > 1)) || !goesOn || (!more && !same && (now !== word || !h.group))) block += 1;
        if (more && !h.group) h = { ...h, group: moreGroup(t) };
        word = now;
        cooked = false;
        acts = 0;
        taught = false;
      } else if (/^(?:step|mixed)$/.test(h?.sec)) taught = true;
      if (h?.sec === 'tip' && sec !== 'end' && !(marked && !row.loose)) aside = { ...(sec === 'tip' && aside ? aside : { sec, group }), para: row.para ?? i, whole: !!h.rest && !/:$/.test(h.rest) && (isSentence(h.rest) || !VARIANT.test(h.rest)) };
      else if (h?.sec) aside = null;
      else if (h?.group && sec === 'tip' && aside?.whole && counts(i + 1)) { sec = aside.sec; aside = null; }
      if (h?.sec) sec = h.sec === 'mixed' ? '' : h.sec;
      else if (h && !h.rest && !sec && listed && !cooked && !row.loose && ALSO.test(t)) sec = 'ingr'; // „А также:“ / „Соль“ / „Зира“, auch wenn über der Liste nichts steht
      else if (h?.group && !h.rest && sec === 'step' && listed && (PART.test(h.group) || COMPONENT.test(h.group)) && [1, 2, 3].filter((k) => rows[i + k] && plainAmount(i + k) && !inOrder.has(i + k) && !isAction(rows[i + k].text)).length >= 2) { // „Начинка:“ mit eigenen Mengen unter den Anweisungen für den Teig
        sec = 'ingr';
        cooked = false;
        acts = 0;
        taught = false;
      }
      else if (h?.group && !h.rest && sec === 'step' && listed && row.gap && !row.loose && [1, 2, 3, 4].filter((k) => rows[i + k] && plainAmount(i + k) && !inOrder.has(i + k) && !isAction(rows[i + k].text)).length >= 3) {
        const dish = lines.find((l) => l.kind === 'ingr' && l.block === block)?.group;
        if (collection || (dish && DISH_TAG.test(dish) && DISH_TAG.test(h.group))) block += 1; // ein weiteres Gericht, sonst nur ein weiterer Teil
        sec = 'ingr';
        cooked = false;
        acts = 0;
        taught = false;
      }
      else if (h?.group && !h.rest && cooked && listed && !row.loose && sec !== 'end' && /topping|garnish|garnitur|garnier|deko|servier|außerdem|extras?(?!\p{L})|optional|подач|украш/iu.test(h.group)) { // „For Toppings:“ über „granola“, „blueberry“
        let end = i + 1;
        while (rows[end] && !heads[end] && (end === i + 1 || !rows[end].gap) && words(rows[end].text) <= 7 && !isAction(rows[end].text) && !isSentence(rows[end].text) && !TIMED.test(rows[end].text) && !/[#@!?]/.test(rows[end].text)) end += 1;
        if (end - i > 2) { sec = 'ingr'; cooked = false; acts = 0; taught = false; }
      }
      if (h?.sec) over = h.sec === 'end' && listed && !!row.loose && !FOOD_VALUES.test(t) && !TOOLS.test(t);
      if (h?.sec) closed = h.sec === 'end' && TOOLS.test(t);
      else if (h && listed && !cooked && RECIPE_HEAD.test(bare(t.replace(/^#+/, '')))) sec = 'step'; // „Рецепт «Борщ»:“ unter den Zutaten
      else if (marked && row.loose && sec === 'step' && acts >= 3 && !h?.sec && ARTICLE.test(bare(t.replace(/^#+/, '')))) { sec = 'end'; over = true; } // „## Warum die Kartoffeln warm ins Dressing kommen“
      else if (marked && !over && /^(?:tip|end)$/.test(sec)) sec = ''; // Mit einer neuen Seitenüberschrift sind Tipps und Nährwerte zu Ende
      const inList = h && !h.sec && next?.para === row.para && mark(i) && before()?.kind === 'ingr' && mark(i - 1) === mark(i);
      if (inList && /^optional$/iu.test(h.group) && plainAmount(i + 1)) { // „• Optional: 1 TL Honig“ bleibt in seiner Gruppe
        for (let k = i + 1; rows[k]?.para === row.para; k += 1) { rows[k] = { ...rows[k], text: `optional: ${rows[k].text}` }; parsed[k] = parseIngredient(rows[k].text); }
        return;
      }
      if (inList) back = { para: row.para, group };
      else if (h && !h.sec && !h.rest && listed && !cooked && mark(i) && before()?.kind === 'ingr' && mark(i - 1) === mark(i) && next && mark(i + 1) !== mark(i) && counts(i + 1)) back = { mark: mark(i), group }; // „• Veggies:“ mit eigener Aufzählung „1. Karotten“. Beim nächsten „•“ geht die Liste weiter
      if (h && !(inList && group && SPICES.test(h.group))) group = h.group; // „- Seasonings: 1 tbsp chili, 1 tsp salt“ mitten in der Marinade ist keine eigene Gruppe
      if (!h?.rest) { add(text, 'head'); return; }
      add(text.slice(0, text.length - h.rest.length).trim() || text, 'head');
      text = h.rest;
      const inner = h.sec === 'ingr' ? headingOf(text) : null;
      if (inner?.group && !inner.sec && !inner.rest && PART.test(inner.group) && (!DISH_TAG.test(inner.group) || heads.slice(i + 1, i + 30).some((x) => x?.group && !x.sec))) { group = inner.group; add(text, 'head'); return; } // „Zutaten: Für das Backblech“
      parsed[i] = parseIngredient(text);
    }
    let last = before();
    if (last?.tm && !cooked) last = lines.filter((l) => !l.tm).pop(); // „10 Sek./Stufe 3“ steht zwischen den Zutaten
    if (sec === 'tip' && /^1[.):]\s/.test(t)) aside = null; // „1. …“ unter „Tipps:“ ist eine eigene Aufzählung
    let tip = null;
    if (sec === 'tip' && aside && !h && (row.para ?? i) !== aside.para && goesOn(i)) {
      if (row.loose) tip = aside; // Auf einer ganzen Seite folgt nach dem Tipp oft anderes: Dort zählt jede Zeile für sich
      sec = aside.sec;
      group ||= aside.group;
      aside = null;
    }
    // Nährwerte über dem Rezept beenden nichts, wenn danach erst die Zutaten kommen
    if (sec === 'end' && !row.loose && !closed && !listed && plainAmount(i) && plainAmount(i + 1) && (parsed[i].unit || (!!mark(i) && mark(i) === mark(i + 2) && plainAmount(i + 2) && !nutrient(i + 2))) && !nutrient(i) && !nutrient(i + 1)) sec = '';
    // „Energiewert: 170 kcal“ und gleich danach die Schritte, ohne „Zubereitung“ darüber
    if (sec === 'end' && !over && listed && !cooked && (inOrder.has(i) || (!closed && (isSentence(text) || /[.!]$/.test(t)) && isAction(text) && !TALK.test(text)))) sec = '';
    // „Ich mache daraus 10 Pasteten. Fertige Pasteten 300 g“: eine einzelne Angabe hinter einem Satz ist keine Zutat
    const inText = !!last && last.kind === 'text' && !row.loose && rows[i - 1]?.para === row.para && isSentence(rows[i - 1].text) && !(next?.para === row.para && plainAmount(i + 1));
    const amidText = inText && sec === 'ingr' && !mark(i);
    const amount = counts(i) && !inOrder.has(i) && !inText;
    const outside = text.replace(/\([^()]*\)/g, ' ');
    const action = isAction(sec === 'ingr' && !cooked && words(outside) ? outside : text);
    const timed = TIMED.test(text) && !(sec !== 'step' && !action && words(text) <= 4 && !/°|\d ?(?:grad|град)|ofen|fryer|духовк/iu.test(text) && /^\d/.test(t) && !/\d\D*\d/.test(t));
    const plain = /\p{L}/u.test(outside) ? outside.trim() : text; // „Greens of choice (I use sautéed kale or dressed spinach.)“
    const short = words(plain) <= 8 && words(text) <= 20 && !isSentence(plain) && !(words(text) > 8 && PERSONAL.test(plain));
    const same = !!mark(i) && last?.kind === 'ingr' && mark(i) === mark(i - 1);
    // „• Chunky Flavor nach Wahl @shop“ mitten in der Aufzählung
    const shop = same && !cooked && words(outside) <= 12 && /\s@[\w.]{3,}/.test(text) && !/(?:^|[^\p{L}])(?:codes?|rabatt|gratis|werbung|anzeige|ad|link)(?!\p{L})/iu.test(text) && !isTalk(t.replace(/@[\w.]+/gu, ' '));
    const talk = !row.loose && !amount && !shop && isTalk(t);
    const amid = sec === 'ingr' && !cooked && !row.loose && !action && !!mark(i) && /^\P{L}*\p{L}+(?: \p{L}+){0,2} ?[,(]/u.test(text) && [1, 2, 3].every((k) => mark(i + k) === mark(i) && words(rows[i + k].text) <= 4 && !isAction(rows[i + k].text));
    if (listed && !amount && /^\s*💡/u.test(row.text) && words(text) >= 4) bulb = row.para ?? i;
    const lead = !listed && !row.loose && !!mark(i) && (mark(i) !== 'emoji' || PANTRY.test(text)) && [i + 1, i + 2].every((k) => mark(k) === mark(i) && counts(k)) && short && words(text) <= 4 && !action; // „- Kartoffeln“ über „- 3 Auberginen“
    // „Für die Kartoffeln:“ und darunter „Petersilie“, „Salz“: Zutaten, auch ohne Mengen und ohne die Überschrift „Zutaten“
    const early = !cooked || (!taught && acts <= 1 && last?.group === group); // „Ist der Guss zu zäh: 1 EL Wasser dazugeben“ mitten in der Liste beendet sie nicht
    const inPart = !!group && early && !row.loose && !row.gap && short && !KITCHEN.test(text) && (PART.test(group) || SERVE.test(group) || COMPONENT.test(group) || EXTRA.test(group)) && /^(?:head|ingr)$/.test(last?.kind) && last.group === group;
    // Die Überschrift stand direkt über ihren Mengen, dann kam eine Leerzeile: „1 Avocado“ danach gehört nicht mehr zur „Sauce“
    if (row.gap && group && !row.loose && amount && last?.kind === 'ingr' && last.group === group && !lines.some((l, k) => l.kind === 'ingr' && l.gap && l.group && lines[k - 1].kind === 'ingr' && lines[k - 1].group === l.group) && lines.filter((l) => l.kind === 'ingr' && l.group === group).slice(0, 2).every((l, k, two) => two.length === 2 && !l.gap)) group = '';
    const anyOf = !!group && early && !row.loose && last?.kind === 'head' && last.group === group && COMPONENT.test(group) && nameList(text);
    const inBrackets = listed && !!row.gap && ASIDE.test(t) && words(t) >= 5 && isAction(t.replace(/^\P{L}+/u, '')); // „(Stir in eggs once the pot is removed from heat)“
    let kind = 'text';
    if (COUNTER.test(t) || MACROS.test(text) || POINTS.test(text) || (nutrient(i) && (nutrient(i - 1) || nutrient(i + 1) || /kcal|kj|kalorien|calories|ккал|(?:pro|je|per|на) (?:portion|person|serving|stück|piece|порци)/iu.test(text)))) kind = 'noise';
    else if (!amount && next && URL_ONLY.test(next.text) && (row.gap || (i && URL_ONLY.test(rows[i - 1].text)))) kind = 'noise'; // „Zum Drucken:“ über einem Link
    else if (!amount && (linked.has(i) || (sec === 'ingr' && listed && row.gap && !row.loose && next && /https?:\/\//.test(next.text) && !PANTRY.test(text)))) kind = 'noise'; // „Meine Backutensilien“ über lauter Links
    else if (NOISE.test(t) && (!amount || /https?:/.test(t)) && (t.length < 200 || /^[#@]/.test(t) || !(action || timed) || talk)) kind = 'noise';
    else if ((sec !== 'ingr' || cooked) && isTags(text)) kind = 'noise';
    else if (CHAPTER.test(t) || (!cooked && sec !== 'step' && last?.kind !== 'ingr' && DURATION.test(t)) || (META.test(t) && (row.loose || (words(t) <= 8 && !isSentence(text)))) || (row.loose && (BUTTON.test(t) || MENU.test(t) || teaser(i) || (CAPTION.test(t) && t.length < 160)))) kind = 'text'; // Kapitelmarken, Angaben, Knöpfe und Bildunterschriften
    else if (PORTIONS.test(t) || PORTIONS.test(bare(text)) || (!lines.some((l) => l.kind === 'ingr') && (YIELD.test(text) || (YIELD_BEHIND.test(text) && [i + 1, i + 2].every((k) => rows[k] && STARTS_WITH_NUM.test(bare(rows[k].text))))))) kind = 'text'; // „(1 Portion)“ über der Liste
    else if (!cooked && (sec === 'ingr' ? seasoning(text) || SALT_IT.test(t) : last?.kind === 'ingr' && !row.gap && SALT_IT.test(t))) kind = 'ingr';
    else if (last?.kind === 'ingr' && !amount && short && heads[i + 1]?.sec === 'ingr' && !heads[i + 1].group && !PANTRY.test(text)) kind = 'text'; // „Pizza aus Nudeln“ über den zweiten „Zutaten:“ ist der nächste Name
    else if ((sec === 'ingr' || (!sec && last?.kind === 'ingr' && counts(i + 1))) && !cooked && !amount && listed && isSentence(text) && VARIANT.test(words(outside) ? outside : text)) kind = 'tip'; // auch „(Alternativ: … Dann könnt ihr …)“
    else if (sec === 'ingr' && !amount && isSentence(text) && [1, 2, 3].some((k) => counts(i + k)) && !lines.some((l) => l.kind === 'ingr' && l.block === block)) kind = 'text'; // „Bei den Zutaten kommt es auf Qualität an.“ über der Liste
    else if (words(plain) <= 7 && words(text) <= 14 && !action && tinOf(text)) kind = 'text';
    else if (sec === 'tip' || bulb === (row.para ?? i) || TIP_LINE.test(t) || (cooked && starred && /^\s*\*(?![*\s])/.test(text)) || (listed && footnote(text))) kind = 'tip';
    else if (sec === 'end') kind = 'text';
    else if (row.loose && words(text) >= 8 && RECIPE_WORD.test(outside) && !KITCHEN.test(text) && !timed && !/час(?:а|ов)?(?!\p{L})|минут|stunde|minute|hours?(?!\p{L})/iu.test(text) && !NUMBERED.test(t) && !aboutFood(text)) kind = 'text'; // „Этот рецепт выручит вас, если …“
    else if ((sec === 'step' || cooked || (listed && !amount && !row.loose)) && words(text) <= (cooked ? 14 : 20) && ((!timed && GOES_WITH.test(t)) || (KEEPS.test(t) && !action))) kind = 'tip';
    else if ((sec === 'step' || cooked) && words(text) <= 22 && !timed && OTHER_AMOUNT.test(t)) kind = 'tip';
    else if ((sec === 'step' || cooked || listed) && !action && !KITCHEN.test(t) && RESULT.test(t)) kind = 'text';
    else if (sec === 'step') kind = talk && (TALK.test(unshown(t)) || isStory(t)) ? 'noise' : 'step';
    else if (inOrder.has(i) || (listed && !cooked && setting(i))) kind = 'step';
    else if (listed && !row.loose && doWith(t)) kind = 'step';
    else if (!amount && listed && !cooked && !row.loose && last?.kind === 'ingr' && FOR_USE.test(t)) kind = 'ingr';
    else if (inBrackets) kind = 'step';
    else if ((sec === 'ingr' || (listed && !sec)) && !cooked && last?.kind === 'ingr' && ASIDE.test(t)) kind = 'ingr';
    else if ((sec === 'ingr' || (listed && !sec)) && !cooked && !timed && NAMED_LIST.test(t) && (EXTRA.test(t) || SPICE_UP.test(t) || COMPONENT.test(t.replace(/:.*$/u, '')))) kind = 'ingr'; // „Toppings nach Wahl: Salat, Tomaten, Gurken“
    else if (amount || amid || (sec === 'ingr' && !cooked && action && !timed && !isSentence(text) && words(text) <= 8 && stillList(i))) kind = 'ingr';
    else if (sec === 'ingr' && !cooked && action && !timed && !isSentence(text) && stillList(i)) kind = 'text';
    else if (!cooked && last?.kind === 'ingr' && words(text) <= 10 && !isSentence(text) && counts(i - 1) && counts(i + 1) && [i - 1, i, i + 1].every((k) => /^\p{L}[^\d.!?:]{1,30} ?[–—-] ?\S/u.test(bare(rows[k].text)))) kind = 'ingr'; // „Яйцо - белок в тесто, желток для смазки“ zwischen „Сахар - 1 ч. л.“ und „Молоко - 250 мл“
    else if (last?.kind === 'step' && last.must && !row.loose && OVEN_SET.test(t)) kind = 'step';
    else if (listed && !cooked && short && last?.kind === 'ingr' && SPLASH.test(t) && [1, 2, 3].some((k) => counts(i + k))) kind = 'ingr'; // „drizzle olive oil to cover“ zwischen den Mengen
    else if (talk && (listed || sec) && isSentence(text)) kind = cooked ? 'talk' : 'text';
    else if (lead || opening.has(i)) kind = 'ingr';
    else if (anyOf) kind = 'ingr';
    else if (timed || action) kind = listed || sec ? 'step' : 'text'; // vor den Zutaten ist es die Einleitung
    else if (RECIPE_WORD.test(outside) || (!amount && NOT_LISTED.test(outside) && !(opens >= 0 && sec === 'ingr' && mark(i) === mark(opens) && words(outside) <= 6)) || (sec !== 'step' && (/^\P{L}*@/u.test(text) || (!amount && !shop && /(?:^|\s)@[\w.]{3,}/.test(text))))) kind = 'text';
    else if ((sec === 'ingr' && (row.gap || SIGNED.test(t)) && last?.kind === 'noise' && !counts(i + 1)) || amidText) kind = 'text'; // Gruß und Name oder Musikangaben nach der Liste
    else if ((listed || sec === 'ingr') && !cooked && !row.loose && !amount && ONLY_PART.test(t) && [i + 1, i + 2].every((k) => rows[k] && !heads[k] && words(rows[k].text) <= 6 && !isAction(rows[k].text))) { group = capital(t); kind = 'head'; } // „marinade“ über „Olive oil“, „Oregano“
    else if (sec === 'ingr' && short && !cooked && !(PERSONAL.test(outside) && words(text) > 5)) {
      // „Frosting“ nach einer Leerzeile, darunter gleich Mengen: neue Gruppe
      const title = t.replace(/ ?\((?:für|for|на|ca\.?) [^)]*\)/iu, '');
      // Dasselbe über einer Aufzählung: Die Zeilen darunter haben Punkte davor, diese nicht
      const over = !mark(i) && !!mark(i + 1) && mark(i + 1) === mark(i + 2) && (counts(i + 1) || counts(i + 2));
      const topped = PURE_PART.test(title) && !!next && !isAction(next.text) && ((row.gap && !next.gap && /,.*,/.test(next.text) && words(next.text) <= 14) || (!mark(i) && !!mark(i - 1) && mark(i - 1) === mark(i + 1) && counts(i + 1)));
      if (topped || (SELF_MADE.test(t) && counts(i + 1) && counts(i + 2)) || (group && !mark(i) && OWN_PART.test(t) && words(t) <= 4 && !/[\d,(]/.test(t) && counts(i + 1))) { group = capital(title); kind = 'head'; } // „Mürbeteig“ über seinen Mengen
      else if (words(title) <= 6 && !/[,(]/.test(title) && !(!!mark(i) && mark(i) === mark(i + 1) && !LOUD(title) && !PURE_PART.test(title)) && (COMPONENT.test(title.replace(/ (?:zum|zur|für|von|vom|aus|mit|for|of|from|with|для|из|с) .*$/iu, '')) || !/\p{L} (?:zum|zur|für|von|vom|aus|mit|for|of|from|with|для|из|с) \p{L}/iu.test(title)) && next && ((row.gap && !next.gap && words(title) <= (COMPONENT.test(title.replace(/ (?:zum|zur|für|for|для) .*$/iu, '')) ? 6 : 4) && counts(i + 1)) || over || ((row.gap || (LOUD(title) && !LOUD(next.text) && !LOUD(rows[i - 1]?.text || ''))) && (PURE_PART.test(title) || (LOUD(title) && COMPONENT.test(title))) && counts(i + 1) && counts(i + 2)))) { group = capital(title); kind = 'head'; } else kind = 'ingr';
    } else if ((listed || (PURE_PART.test(t) && heads.slice(i + 1, i + 25).some((h) => h?.group))) && !row.loose && short && words(text) <= 4 && (COMPONENT.test(t) || PURE_PART.test(t)) && (row.gap || last?.kind !== 'ingr') && counts(i + 1) && counts(i + 2)) { group = capital(t); kind = 'head'; } else if (inPart || (last?.kind === 'ingr' && !row.gap && ((short && (words(text) <= 6 || (words(outside) <= 4 && /\)\P{L}*$/u.test(text)))) || pantryList(text) || (same && !cooked && words(text) <= 14))) && !PERSONAL.test(outside)) kind = 'ingr';
    if (kind === 'step' && /\?\P{L}*$/u.test(t) && words(t) <= 8 && !timed && !NUMBERED.test(t) && !(next && NUMBERED.test(bare(next.text)))) kind = 'text'; // „Werdet ihr es nachkochen?“
    if (tip && kind !== 'ingr') { sec = 'tip'; aside = tip; }
    listed ||= kind === 'ingr';
    const tm = kind === 'step' && !cooked && setting(i);
    cooked ||= kind === 'step' && !tm;
    if (kind === 'step' && !tm) acts += 1;
    if (kind === 'step' && (NUMBERED.test(t) || !done.no)) done = { no: Number(t.match(NUMBERED)?.[1] || 0), mark: sign(i) };
    if (kind === 'ingr') done = { no: 0, mark: '' };
    // Auf einer ganzen Seite steht zwischen den Zutaten auch anderes: Ohne Menge zählt dort nur, was sicher eine Zutat ist
    const sound = amount || !row.loose || boxed.has(i) || PANTRY.test(text) || (words(text) <= 6 && (counts(i - 1) || counts(i + 1)));
    add(text, kind, kind === 'ingr' ? { must: (amount || sec === 'ingr' || inPart || same || lead || anyOf || opening.has(i) || (listed && !row.loose && FOR_USE.test(t))) && sound && !ASIDE.test(t), item: parsed[i] }
      : tm ? { must: true, tm } : kind === 'step' ? { must: inOrder.has(i) || inBrackets || (!talk && (NUMBERED.test(t) || OVEN_SET.test(t) || ((action || timed) && (!row.loose || words(text) >= 3 || (words(text) > 1 && /[.!]$/.test(text)))) || (strange && sec === 'step' && isSentence(text)))) } : {});
  });
  // Sätze ohne Kochwort („Lachs und Spinat in die Form.“, „Wenn es zerfällt, …“) gehören zu den Schritten, zwischen denen oder in
  // deren Absatz sie stehen
  if (!strange || inOrder.size > 2) {
    const must = lines.filter((l) => l.kind === 'step' && l.must && !l.loose);
    lines.forEach((l) => {
      if (!/^(?:text|talk)$/.test(l.kind) || l.loose || words(l.text) < 3 || (l.kind === 'talk' && !aboutFood(l.text))) return;
      const mates = must.filter((x) => x.block === l.block);
      const [first, end] = [mates[0], mates[mates.length - 1]];
      if (first && !NOISE.test(bare(l.text)) && !(isTalk(l.text) && !aboutFood(l.text)) && ((l.n > first.n && l.n < end.n) || ((l.para === first.para || l.para === end.para) && (isSentence(l.text) || aboutFood(l.text)))) && !RECIPE_WORD.test(l.text)) l.kind = 'step';
    });
  }
  lines.forEach((l) => { if (l.kind === 'talk') l.kind = 'noise'; });
  if (!cooked && listed) lines.forEach((l) => { if (l.kind === 'text' && !l.loose && TIMED.test(l.text) && isAction(l.text) && !isTalk(l.text) && !CHATTY.test(l.text)) Object.assign(l, { kind: 'step', must: true, block }); });
  // „Salz und Pfeffer“ mitten in einer Liste mit Mengen gehört dazu, auch wenn darüber keine Überschrift steht
  const amountAt = (l) => l?.kind === 'ingr' && l.item.amount > 0;
  lines.forEach((l, i) => { if (l.kind === 'ingr' && !l.must && !l.gap && !ASIDE.test(l.text) && lines.slice(Math.max(0, i - 4), i).some(amountAt) && lines.slice(i + 1, i + 5).some(amountAt)) l.must = true; });
  // „Salz, Pfeffer“ als letzte Zeile der Liste und „…, 1 EL Butter, Petersilie“ in einer Aufzählung
  lines.forEach((l, i) => { if (l.kind === 'ingr' && !l.must && !l.gap && !l.loose && lines[i - 1]?.kind === 'ingr' && lines[i - 1].must && words(l.text) <= 5 && !ASIDE.test(l.text) && (PANTRY.test(l.text) || l.para === lines[i - 1].para)) l.must = true; });
  // „Zutaten für 10 Personen“, „Pfeffi-Kuchen für Erwachsene“, „Teig:“: Über der ersten Gruppe steht noch einmal der Name von ganz oben
  const inTitle = (l, i) => { const w = (fold(l.text).match(/\p{L}{5,}/gu) || []); return w.length > 0 && lines.slice(0, i).some((x) => x.kind === 'text' && w.some((y) => fold(x.text).includes(y))); };
  lines.forEach((l, i) => { if (l.kind === 'ingr' && !l.item.amount && !l.group && !l.loose && lines[i + 1]?.kind === 'head' && lines[i + 1].group && lines[i - 1]?.kind !== 'ingr' && !PANTRY.test(l.text) && inTitle(l, i)) Object.assign(l, { kind: 'text', must: false }); });
  // „1,5 kg Huhn“ allein in der Zeile über „Zutaten für die Marinade:“
  lines.forEach((l, i) => {
    const h = lines[i + 1];
    if (!/^(?:text|ingr)$/.test(l.kind) || l.loose || l.sure || h?.kind !== 'head' || !h.block || h.block === l.block || !h.group || headingOf(h.text)?.sec !== 'ingr' || words(l.text) > 6 || !STARTS_WITH_NUM.test(bare(l.text)) || TIMED.test(l.text) || PORTIONS.test(bare(l.text)) || lines.slice(0, i).some((x) => x.kind === 'ingr')) return;
    const item = parseIngredient(l.text);
    if (item.amount && item.name && !NOT_LISTED.test(l.text) && !RECIPE_WORD.test(l.text)) Object.assign(l, { kind: 'ingr', must: true, sure: true, item, block: h.block, group: '' });
  });
  // „Борщ от бывшей“ / „Говядина на кости“ / „Свекла 2 шт“: Kommt die Zeile zwischen dem Namen und der Liste in den Schritten vor, ist sie die erste Zutat
  const cooking = fold(lines.filter((l) => l.kind === 'step' && !l.loose).map((l) => l.text).join(' '));
  const stem = (w) => w.slice(0, Math.max(4, w.length - 2));
  lines.forEach((l, i) => {
    const above = lines[i - 1];
    if (l.kind !== 'text' || l.loose || l.gap || above?.kind !== 'text' || above.para === l.para || words(l.text) > 4 || /[\d.!?:,#@]/.test(l.text) || !lines.slice(i + 1, i + 5).every((x) => x.kind === 'ingr') || lines.length < i + 5 || lines[i + 1].gap || lines.slice(0, i).some((x) => x.kind === 'ingr') || RECIPE_WORD.test(l.text) || PERSONAL.test(l.text) || CHATTY.test(l.text) || /^\P{L}*(?:mit|ohne|aus|für|with|without|for|from|с|со|без|из|для|на|в)(?!\p{L})/iu.test(l.text)) return;
    const known = fold([...lines.slice(0, i), ...lines.filter((x) => x.kind === 'ingr')].map((x) => x.text).join(' '));
    if ((fold(l.text).match(/\p{L}{4,}/gu) || []).some((w) => cooking.includes(stem(w)) && !known.includes(stem(w)))) Object.assign(l, { kind: 'ingr', must: true, item: parseIngredient(l.text), group: lines[i + 1].group, block: lines[i + 1].block });
  });
  // „Куриный окорочок - 2 шт.“ / „Или говядина - 500 гр.“: gehört als Zusatz zur Zutat darüber
  lines.forEach((l, i) => { if (l.kind === 'ingr' && !l.sure && lines[i - 1]?.kind === 'ingr' && !l.gap && IN_PLACE_OF.test(l.text)) Object.assign(l, { option: true, must: false }); });
  // Erst „Zubereitung:“, darunter „Zutaten:“: Die Anweisungen gehören zur einzigen Liste
  const [only, ...others] = new Set(lines.filter((l) => l.kind === 'ingr' && l.must).map((l) => l.block));
  const above = lines.filter((l) => l.kind === 'step' && l.must && !l.loose);
  if (only && !others.length && above.length > 1 && above.every((l) => l.block < only)) lines.forEach((l) => { if (l.n >= above[0].n && l.n <= above[above.length - 1].n) l.block = only; });
  // „dann könnt ihr gerne“ / „bei ESN und OACE den“ / „Rabattcode: …“: Der ganze Satz ist Werbung, auch wenn er über mehrere Zeilen geht
  const unfinished = (l) => /,\P{L}*$/u.test(l.text) || OPEN_END.test(l.text) || /^\P{L}*\p{Ll}/u.test(l.text) || CHATTY.test(l.text);
  lines.forEach((l, i) => {
    if (l.kind !== 'noise' || !AD_CODE.test(l.text)) return;
    for (let k = i - 1; k >= Math.max(0, i - 6) && lines[k].kind === 'text' && !lines[k + 1].gap && !/[.!?…:]\P{L}*$/u.test(lines[k].text) && unfinished(lines[k]); k -= 1) lines[k].kind = 'noise';
    for (let k = i + 1; lines[k]?.kind === 'text' && !lines[k].gap && /^\P{L}*\p{Ll}/u.test(lines[k].text) && k < i + 4; k += 1) lines[k].kind = 'noise'; // „benutzen, um den Rabatt zu bekommen“
  });
  // Eine einzelne Zahl weit vor der Zutatenliste („10 Abendessen-Ideen“) ist keine Zutat
  const first = lines.findIndex((l) => l.kind === 'head' && l.block);
  lines.forEach((l, i) => { if (i < first && l.kind === 'ingr' && !l.sure && lines[i + 1]?.kind !== 'ingr' && lines[i - 1]?.kind !== 'ingr') Object.assign(l, { kind: 'text', must: false }); });
  return lines;
}

// Aufeinanderfolgende Zeilen mit höchstens gap Zeilen Abstand zusammenfassen
const runs = (list, gap) => list.reduce((all, l) => { const last = all[all.length - 1]; if (last && l.n - last[last.length - 1].n <= gap) last.push(l); else all.push([l]); return all; }, []);
// Auf einer ganzen Seite stehen auch Menüs, Anreißer und Kommentare. Fehlen darf nur nicht, was zum Rezept gehört: die lange
// Zutatenliste und die Anweisungen danach
function core(lines) {
  const must = lines.filter((l) => l.must);
  const weight = (run) => run.filter((l) => l.item.amount).length + run.length / 10;
  // „Kasserollen 3 l“, „Kasserollen 5 l“ … im Menü eines Ladens: fünf gleiche Namen hintereinander sind keine Zutaten
  const ingr = must.filter((l) => l.kind === 'ingr');
  const twins = (i, dir) => { const name = letters(ingr[i].item.name); let k = i + dir; while (ingr[k] && letters(ingr[k].item.name) === name) k += dir; return Math.abs(k - i) - 1; };
  const all = runs(ingr.filter((l, i) => twins(i, 1) + twins(i, -1) < 4), 8);
  const most = Math.max(0, ...all.map(weight));
  const lists = most > 2 ? all.filter((run) => weight(run) >= most / 2) : [];
  const keep = new Set(lists.flat());
  const names = lists.flat().map((l) => l.item.name);
  // „Die Rouladen zurücklegen“ handelt von den „Rinderrouladen“ der Zutatenliste
  const about = (l) => { const long = (l.text.match(/\p{L}{5,}/gu) || []).map(letters); return names.some((x) => overlap(x, l.text) > 0 || long.some((w) => letters(x).includes(w))); };
  (lists.length ? lists : [[]]).forEach((list, k) => {
    const from = list[0]?.n ?? 0;
    const to = lists[k + 1]?.[0].n ?? Infinity;
    const steps = must.filter((l) => l.kind === 'step' && l.n > from && l.n < to);
    const start = lines.find((l) => l.kind === 'head' && l.n > from && l.n < to && headingOf(l.text)?.sec === 'step' && steps.some((x) => x.n > l.n && x.n <= l.n + 6));
    if (!start && !list.length) return; // weder Zutaten noch „Zubereitung“
    let end = 0;
    const cooking = (l) => TIMED.test(l.text) || KITCHEN.test(l.text) || about(l);
    // „Neue Regeln für Heizungen kommen“ dazwischen ist eine Schlagzeile: ohne Punkt und ohne eine Zutat
    runs((start ? steps.filter((l) => l.n > start.n) : steps).filter((l) => /[.!…:)]$/.test(l.text) || cooking(l)), 4).forEach((run) => {
      // Werbung mitten im Rezept: Danach geht es nur weiter, wenn wieder von den Zutaten oder vom Kochen die Rede ist
      if (end ? run[0].n - end > 14 || run.length < 2 || run.filter(cooking).length < run.length / 2 : run.length < 2 && !about(run[0])) return;
      run.forEach((l) => keep.add(l));
      end = run[run.length - 1].n;
    });
  });
  // Manche Seiten zeigen erst die Zubereitung und darunter die Zutaten
  const list = lists[0]?.[0];
  const above = list && !must.some((l) => l.kind === 'step' && keep.has(l)) && lines.filter((l) => l.kind === 'head' && l.n < list.n && headingOf(l.text)?.sec === 'step').pop();
  if (above) lines.forEach((l) => { if (l.n > above.n && l.n < list.n) { l.block = list.block; if (l.kind === 'step' && l.must) keep.add(l); } });
  lines.forEach((l) => { if (l.loose && l.must && !keep.has(l)) l.must = false; });
  return lines;
}

// Seiten ohne Rezept-Block und kopierte Tabellen: „Говядина / 500 / г“ oder „280 g / Weizenmehl“ auf eigenen Zeilen wieder zusammensetzen
const AMOUNT_ONLY = when(/^.{0,16}[\d½⅓⅔¼¾⅛]/, `^(?:${ABOUT} ?)?${NUM}(?: ?[-–—] ?${NUM})? ?(?:(?:${UNIT})\\.?)?$`, 'iu');
const UNIT_ONLY = when(rx(/^\p{L}[^\s]{0,10}(?: ?\p{L}+){0,2}\.?$/u), `^(?:${UNIT})\\.?$`, 'iu');
// „Картофель 5“ / „шт.“ und „Соль“ / „по вкусу“
const PURPOSE_ONLY = when(/^[\d¼-¾⅓-⅞].*(?:в|на|для|zum|zur|für|for|to) /i, `^${NUM}(?: ?[-–] ?${NUM})? ?(?:${UNIT})\\.? ?(?:[—–-] ?)?(?:в|на|для|zum|zur|für|for|to) (?:тест|панир|соус|жарк|посып|die |den |das |the )?\\p{L}+`, 'iu');
const TASTE_ONLY = /^(?:nach (?:geschmack|belieben|bedarf)|to taste|as needed|по вкусу|за смаком|q\. ?b\.?|quanto basta|al gusto)$/iu;
const NAME_NUMBER = rx(`^\\p{L}.{1,60} ${NUM}$`, 'u');
const joinUnits = (list) => list.reduce((all, r) => {
  const last = all[all.length - 1];
  if (last && words(last.text) <= 8 && ((UNIT_ONLY(r.text) && NAME_NUMBER.test(last.text)) || (TASTE_ONLY.test(r.text) && /\p{L}$/u.test(last.text) && !headingOf(last.text)))) all[all.length - 1] = { ...last, text: `${last.text} ${r.text}` }; else all.push(r);
  return all;
}, []);
// „1 Stück, mittelgroß“, „2 Blatt/Blätter“ → [Menge, Zusatz]
const bareAmount = (text) => { const [, amount, how] = text.replace(/\((?:n|en|e|er|r|s)\)/gu, '').replace(/^(\P{L}*\p{L}+)\/\p{L}+(?=,|$)/u, '$1').match(/^([^,]+?), ?(\(.+\)|(?!\d)[^,.]{3,30})$/u) || []; return amount && AMOUNT_ONLY(amount) ? [amount, how] : [text.replace(/^(\P{L}*\p{L}+)\/\p{L}+$/u, '$1')]; };
function joinAmounts(list) {
  const rows = joinUnits(list);
  const heads = rows.map((r) => headingOf(r.text));
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    out.push(rows[i]);
    if (heads[i]?.sec !== 'ingr') continue;
    let from = i + 1; // Zwischen der Überschrift und der Liste stehen manchmal ein paar Sätze
    while (from < i + 5 && rows[from] && !heads[from] && isSentence(rows[from].text)) { out.push(rows[from]); from += 1; }
    let end = from;
    while (end < rows.length && !(heads[end]?.sec && heads[end].sec !== 'ingr') && !isSentence(rows[end].text)) end += 1;
    const list = rows.slice(from, end);
    const lone = list.map((r) => r.text.length < 50 && !!AMOUNT_ONLY(bareAmount(r.text)[0]));
    if (lone.filter(Boolean).length < 4 || list.filter((r) => { const x = parseIngredient(r.text); return x.amount && x.name; }).length > lone.filter(Boolean).length) { i = from - 1; continue; }
    const name = (k) => list[k] && !lone[k] && !heads[from + k] && !UNIT_ONLY(list[k].text) && words(list[k].text) <= 9 && !BUTTON.test(bare(list[k].text)) && !MENU.test(list[k].text);
    // Steht direkt unter einer Überschrift eine Menge, kommt sie vor dem Namen. Steht dort ein Name und dann die Menge, danach
    const vote = lone.reduce((n, x, k) => (k && !heads[from + k - 1] ? n : n + (x ? -1 : name(k) && lone[k + 1] ? 1 : 0)), 0);
    const before = vote ? vote > 0 : lone.filter((x, k) => x && name(k - 1)).length >= lone.filter((x, k) => x && name(k + 1)).length;
    for (let k = 0; k < list.length; k += 1) {
      const at = before ? k + 1 : k;
      const unit = lone[at] && UNIT_ONLY(list[at + 1]?.text || '') ? 1 : 0;
      if (before && name(k) && lone[at]) {
        const [amount, how] = bareAmount(list[at].text);
        out.push({ ...list[k], text: how ? `${amount} ${list[k].text}${/^\(/.test(how) ? ' ' : ', '}${how}` : `${list[k].text} — ${amount}${unit ? ` ${list[at + 1].text}` : ''}` });
        k = at + unit;
      } else if (!before && lone[k] && name(k + 1 + unit)) {
        out.push({ ...list[k], text: [list[k], ...(unit ? [list[k + 1]] : []), list[k + 1 + unit]].map((r) => r.text).join(' ') });
        k += 1 + unit;
      } else out.push(list[k]);
    }
    i = end - 1;
  }
  return out;
}

// „1️⃣ Mehl sieben 2️⃣ …“ → „1. Mehl sieben“ in eigenen Zeilen, „Schritt 1️⃣“ → „Schritt 1“
const KEYCAPS = rx(/(\p{L} )?[ \t]*((?:\d\ufe0f?\u20e3)+|\u{1f51f})(?:\d\ufe0f)?[ \t]*[.:)]?[ \t]*/gu);
// „𝗭𝘂𝘁𝗮𝘁𝗲𝗻“ und „Ⓩⓤⓣⓐⓣⓔⓝ“ in normalen Buchstaben
// Schmuckschrift aus fremden Alphabeten: „ᕼIGᕼ ᑭᖇOTᗴIᑎ“, „ᴢᴜᴛᴀᴛᴇɴ“, „🅩🅤🅣🅐🅣🅔🅝“
const LOOKS = Object.fromEntries([['ᗩᗷᑕᗪᗞᗴᖴᘜᕼᒍᒪᗰᑎᗝᑭᑫᖇᔕᑌᐯᗯ᙭ᘔ', 'ABCDDEFGHJLMNOPQRSUVWXZ'], ['ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ', 'abcdefghijklmnopqrstuvwyz']].flatMap(([from, to]) => [...from].map((x, i) => [x, to[i]])));
const plainLetters = (s) => s.replace(/[\u1401-\u167fᴀ-ᴢʙɢʜɪʟɴʀʏǫꜰꜱ]/gu, (x) => LOOKS[x] || x)
  .replace(/(?:[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}]\ufe0f?){3,}/gu, (x) => [...x.replace(/\ufe0f/g, '')].map((c) => String.fromCharCode(65 + ((c.codePointAt(0) - 0x1f150) % 32))).join(''))
  .replace(/[\u0305\u0332\u0333\u0335\u0336]/g, '');
const FANCY = /[\u{1d400}-\u{1d7ff}\u24b6-\u24e9\uff01-\uff5e]+/gu;
// Eine Zeile bricht mitten im Satz um: „… damit die Nudeln nicht am“ / „Boden kleben bleiben“
const BREAKS_OFF = /(?:^|[\s(])(?:der|die|das|den|dem|des|eine?[nmrs]?|und|oder|mit|in|im|ins|am|an|auf|aus|für|von|vom|zu|zum|zur|bei|bis|nach|nicht|the|an?|and|or|with|of|to|on|for|until|и|в|на|с|для|до|или)$/iu;
const signOf = (line) => tidy(line).match(BULLET)?.[0] || '';
// „4 EL Butter“ / „- 2 EL zum Anbraten“, „1 Gans“ / „5 Kilo mit Innereien“: Die zweite Zeile erklärt nur die erste
const SHARE_LINE = rx(`^(?:davon )?(?:${ABOUT} ?)?${NUM}(?: ?(?:[-–]|bis|to) ?${NUM})? ?(?:(?:(\\p{L}[\\p{L}./ ]{0,20}?)\\.? )??(?:(?:davon |of which )?(?:to|for|zum|zur|fürs|für|для) \\p{L}|(?:davon|of which|из них)(?!\\p{L}))|(?:kg|kilo|g|lbs?|pounds?|кг) (?:mit|with|с) \\p{L})`, 'iu');
const SHARE = (t) => { const m = t.match(SHARE_LINE); return !!m && (!m[1] || !!UNIT_ONLY(m[1])); };
const joinShares = (rows) => rows.reduce((all, r) => {
  const p = all[all.length - 1];
  const t = bare(r.text).replace(/^(?:and|und|и) /iu, '');
  const prev = p ? p.text.trimEnd() : '';
  const own = !!p && !r.gap && !r.kind && !r.loose && SHARE(t) && !NUMBERED.test(t) && words(t) <= 9 && !TIMED.test(t) && (/ (?:to|for) /i.test(t) || !isAction(t.replace(/^.*?(?:zum|zur|fürs|für|для) /iu, '')))
    && STARTS_WITH_NUM.test(bare(prev)) && !NUMBERED.test(tidy(prev)) && /\p{L}/u.test(prev) && prev.length < 140 && !/[:!?]$/.test(prev) && !SHARE(bare(prev));
  if (!own) { all.push(r); return all; }
  const more = prev.match(/^(.* \()([^()]*)\)$/);
  all[all.length - 1] = { ...p, text: more && SHARE(more[2]) ? `${more[1]}${more[2]}, ${t.replace(/[.\s]+$/, '')})` : `${prev.replace(/\.$/, '')} (${t.replace(/[.\s]+$/, '')})` };
  return all;
}, []);
const joined = (lines) => lines.reduce((all, line, i) => {
  const prev = all[all.length - 1] || '';
  const t = tidy(line);
  const inside = /\(\s*[\p{L}\d][^()]*$/u.test(prev) && prev.length <= 200 && !!t && !BULLET.test(t) && !NUMBERED.test(t) && /^[^()]*\)/.test(lines.slice(i, i + 3).map((x) => (BULLET.test(tidy(x)) || !tidy(x) ? '(' : x)).join(' '));
  const sign = signOf(prev);
  const wraps = !!sign && signOf(lines[i - 1] || '') === sign && /^(?:\p{Ll}|z\. ?b\.)/iu.test(t) && !/^\p{Lu}/u.test(t) && !BULLET.test(t) && words(t) <= 12 && /[^.!?:;]\s*$/u.test(prev) && signOf(lines[i + 1] || '') === sign && !STARTS_WITH_NUM.test(t) && !(words(t) <= 2 && COMPONENT.test(t) && !BREAKS_OFF.test(prev.trimEnd())) && lines.filter((x) => signOf(x) === sign).length >= 3;
  if (inside || wraps) { all[all.length - 1] = `${prev.trimEnd()} ${t}`; return all; }
  if (/^\s*\d{1,3}\s*$/.test(prev) && /^(?:°|grad(?!\p{L})|градус)/iu.test(t)) { all[all.length - 1] = `${prev.trim()} ${t}`; return all; } // „180“ / „Grad, Umluft“
  if (/(?:°|°c|grad(?: celsius)?)\s*$/iu.test(prev) && /^(?:umluft|heißluft|o\/u(?:-?hitze)?|ober ?-? ?(?:\/|und|&)? ?-?unterhitze|fan|convection)(?!\p{L})/iu.test(t)) { all[all.length - 1] = `${prev.trim()} ${t}`; return all; } // „200 Grad“ / „Umluft“
  const open = !/[.!?:;,…)]\s*$/u.test(prev);
  const between = !sign && open && /^\p{Ll}/u.test(t) && words(t) <= 8 && !!prev && !/^\s*#/.test(prev) && !!signOf(lines[i + 1] || '') && signOf(lines[i + 1]) === signOf(lines[i - 2] || '');
  if (between) { all[all.length - 1] = `${prev.trimEnd()} ${t}`; return all; }
  const inBrackets = prev.length >= 50 && /\)\s*$/.test(prev) && /^\p{Ll}\p{L}+/u.test(t) && isAction(prev) && isAction(t) && !STARTS_WITH_NUM.test(bare(prev)); // „… in dünne Scheiben (ca. 1 mm)“ / „schneiden und …“
  const goesOn = inBrackets || /[^.!?:;,]\s*$/u.test(prev) && TIMED.test(prev) && !isAction(prev) && words(prev) <= 8 && /^(?:ca\.?|etwa|für|for|about|около|на) ?\d/iu.test(t) && isAction(t); // „Bei 170 Grad Umluft“ / „ca. 8 Minuten backen“
  const off = goesOn || (prev.length >= 30 && /\p{L}/u.test(t) && !BULLET.test(t) && !/^#/.test(t) && (BREAKS_OFF.test(prev.trimEnd()) || (prev.length >= 50 && /^\p{Ll}\p{L}+/u.test(t) && open && (tongue(prev) === 'de' || (/[.!?] /.test(prev) && words(prev) >= 10)))));
  const cut = /^\p{Ll}/u.test(t) && ((/\p{L}{3},?\s*$/u.test(prev) && (isAction(prev) || (isAction(t) && (TIMED.test(prev) || KITCHEN.test(prev)))) && /^\p{L}+(?:en|ern|eln)[.!…]*$/u.test(t)) || (isAction(prev) && /(?:\s(?:und|and|и)|,)\s*$/iu.test(prev) && isAction(t) && prev.length < 200)); // „Die Eier trennen und“ / „das Eiweiß steif schlagen“, „in den Ofen“ / „geben“
  const more = /\s(?:und|and|и)\s*$/iu.test(prev) && BULLET.test(t) && /^\p{Ll}/u.test(bare(t)); // „👉Die Soße darüber und“ / „👉mit Käse bestreuen“
  if ((off || cut || more) && !/^\s*#/.test(prev)) all[all.length - 1] = `${prev.trimEnd()} ${more ? bare(t) : t}`; else all.push(line);
  return all;
}, []);
const CIRCLED = /(^|\n)[ \t]*([\u2460-\u2473\u2776-\u2793])[ \t]*/gu; // „➊ Свинина“, „① Teig kneten“
const circled = (c) => { const n = c.codePointAt(0); return n < 0x2776 ? n - 0x245f : ((n - 0x2776) % 10) + 1; };
const keycaps = (text) => text.replace(CIRCLED, (all, line, c) => `${line}${circled(c)}. `).replace(KEYCAPS, (all, word, key, at, whole) => {
  const n = /\d/.test(key) ? key.replace(/\D/g, '') : '10';
  if (word && /(?:schritt|step|шаг)$/iu.test(whole.slice(0, at + 1))) return `${word}${n}: `;
  return `${word || ''}${word || /[^\n \t][ \t]*$/.test(whole.slice(0, at)) ? '\n' : ''}${n}. `;
});
// „1“ / „Den Ofen vorheizen …“ / „2“ / …: Die Nummer steht allein über ihrem Schritt
function joinNumbers(rows) {
  const lone = rows.map((r, i) => (/^\d{1,2}[.)]?$/.test(r.text) && rows[i + 1] && words(rows[i + 1].text) >= 4 ? parseInt(r.text, 10) : 0));
  const list = lone.filter(Boolean);
  if (list.length < 2 || !list.every((n, i) => n === i + 1)) return rows;
  return rows.flatMap((r, i) => (lone[i] ? [] : lone[i - 1] ? [{ ...r, text: `${lone[i - 1]}. ${r.text}`, gap: r.gap || rows[i - 1].gap }] : [r]));
}

// „500 g Mehl || 500 g flour“: dieselben Zeilen in zwei Sprachen nebeneinander. Untereinander sind es zwei Fassungen
const SIDES = [/ ?\|\| ?/, / \/\/ /, / \| /, / \/ /];
const digits = (s) => (s.match(ALL_NUMBERS) || []).join(' ');
function sideBySide(lines) {
  for (const sep of SIDES) {
    const two = lines.map((l) => { const x = l.split(sep); return x.length === 2 && x.every((y) => /\p{L}{2}/u.test(y)) ? x : null; });
    if (two.filter((x) => x && digits(x[0]) && digits(x[0]) === digits(x[1])).length < 4) continue;
    const from = two.findIndex(Boolean);
    const to = two.length - [...two].reverse().findIndex(Boolean);
    const part = (k) => two.slice(from, to).map((x, i) => (x ? x[k] : k ? '' : lines[from + i]));
    return [...lines.slice(0, from), ...part(0), '', ...part(1), ...lines.slice(to)];
  }
  return lines;
}

// „Fertig :) Dann …“: Smileys werden zum Punkt oder fallen weg. In „(oder mehr :D)“ bleibt die Klammer zu
const noSmileys = (line) => line.replace(/\s[:;]['’]?-?(?:[DPp]|[)(]+)(?=[\s.!?,)]|$)(?=(\s+["„“(]?\p{Lu})?)/gu, (m, next, at) => {
  const before = line.slice(0, at);
  return `${before.lastIndexOf('(') > before.lastIndexOf(')') && m.endsWith(')') ? ')' : ''}${next && /[^.!?…,;:\s]$/u.test(before) ? '.' : ''}`;
});
// „Ge- mischte Suppe“: Trennstriche aus gedruckten Texten. „Zwiebel- und Lauchringe“ bleibt
const HYPHEN = rx(/(\p{L}\p{Ll})- (?!(?:und|oder|bzw|sowie|bis|and|or|to|als|wie|u|o)(?!\p{L}))(?=[a-zäöüß]{2})/gu);
const unhyphen = (line) => (/\p{Ll}- [a-zäöüß]{2}/u.test(line) && tongue(line) === 'de' ? line.replace(HYPHEN, '$1') : line);
// Bilddaten und endlose Adressen in einem eingefügten Text
const JUNK = /[\w+/=%&?.,:;~-]{300,}/g;
const GLUED_HEAD = /([\p{Ll}\d.!?)])((?:Zutaten|Zubereitung|Ingredients|Instructions|Directions|Ингредиенты|Приготовление)(?=[\s:]))/gu;
const GLUED_DASH = rx(/([\p{L}:)])- ?(?=[\d½⅓⅔¼¾⅛])/gu);
const unglue = (text) => text.replace(GLUED_HEAD, '$1\n$2').split('\n').map((x) => ((x.match(GLUED_DASH) || []).length > 2 ? x.replace(GLUED_DASH, '$1\n- ') : x)).join('\n');
// „100 ml Milch200 ml Wasser“, „1 Würfel Hefe1 EL Zucker“, „400 g Hackfleisch1 ZwiebelFrische Petersilie“: Beim Teilen sind alle
// Zeilenumbrüche verloren gegangen
const STUCK = rx(`([#@]\\S+)|(\\p{Ll}{3,}|\\))(?=${NUM}( ?)(\\p{L}+))`, 'gu');
const STUCK_WORDS = /([#@]\S+)|(\p{Ll}{3})(?=\p{Lu}\p{Ll}{3})/gu;
const unstick = (text) => {
  const starts = (word, gap, next) => !!word && !/(?:type?|nr|stufe|tag|teil|vitamin|omega)$/iu.test(word) && (!!UNIT_ONLY(next) || (!!gap && /^\p{Lu}\p{Ll}{2}/u.test(next)));
  if ([...text.matchAll(STUCK)].filter((m) => starts(m[2], m[3], m[4])).length < 3) return text;
  return text.split('\n').map((x) => (/\d/.test(x) ? x.replace(STUCK, (all, tag, word, gap, next) => (starts(word, gap, next) ? `${word}\n` : all)).replace(STUCK_WORDS, (all, tag, word) => (tag ? all : `${word}\n`)) : x)).join('\n');
};
const LAST_TAGS = rx(/(?:\s*#[\p{N}_]*\p{L}[\p{L}\p{N}_]*)+\s*$/u); // Hashtags am Ende einer Zeile

// Aus einem Chat kopiert: „[24.12.26, 18:03:12] Mama: 500 g Quark“ (WhatsApp), „Мама, [24.12.2026 18:03]“ als eigene Zeile (Telegram)
const DAY_TIME = '\\[?\\d{1,4}[./-]\\d{1,2}[./-]\\d{2,4},? (?:um )?\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2})?(?: ?[ap]\\.?m\\.?)?\\]?';
const CHAT_LINE = new RegExp(`^[\\u200e\\u200f ]*${DAY_TIME}(?: ?[-–] ?| )([^:\\n]{1,40}): `, 'gim');
// „[24.12.26, 18:06] Tom: Danke!“ unter dem Rezept ist die Antwort. Das Rezept schickt, wer am meisten schreibt
function chat(text) {
  const [first, ...rest] = text.split(CHAT_LINE);
  if (!rest.length) return text;
  const said = new Map();
  rest.forEach((x, i) => { if (i % 2) said.set(rest[i - 1], (said.get(rest[i - 1]) || 0) + x.length); });
  const cook = [...said].sort((a, b) => b[1] - a[1])[0][0];
  return first + rest.filter((x, i) => i % 2 && (rest[i - 1] === cook || /\d/.test(x) || words(x) > 8)).join('');
}
const CHAT_HEAD = new RegExp(`^[^\\n:]{0,40}?,? ?${DAY_TIME}:?[ \\t]*$`, 'gim');
// Eine Zeile einer Tabelle: „| Mehl | 300 g | gesiebt |“, „| 1 | Teig kneten |“
function tableRow(line) {
  const cells = line.replace(/^\s*\||\|\s*$/g, '').split('|').map((x) => x.trim()).filter(Boolean);
  if (cells.some((x) => /^(?:zutat(?:en)?|ingredients?|ингредиенты?|продукты?)$/iu.test(x))) return 'Zutaten:';
  if (/^\d{1,2}[.)]?$/.test(cells[0]) && isAction(cells[1] || '')) return `${parseInt(cells[0], 10)}. ${cells.slice(1).join(' ')}`;
  const at = cells.findIndex((x) => STARTS_WITH_NUM.test(x));
  if (at < 1) return cells.join(' ');
  const unit = UNIT_ONLY(cells[at + 1] || '') ? 1 : 0;
  const more = cells.slice(at + 1 + unit);
  return `${cells.slice(0, at).join(', ')} - ${cells.slice(at, at + 1 + unit).join(' ')}${more.length ? ` (${more.join(', ')})` : ''}`;
}
const TABLE_LINE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?)?\s*$/;
function tables(text) {
  if (!/^\s*\|.*\|\s*$|-{2,}:?\s*\|/m.test(text)) return text;
  const lines = text.split('\n');
  const rule = lines.map((x) => TABLE_LINE.test(x));
  // Ohne Striche am Rand gehören nur Zeilen dazu, die an der Trennlinie hängen
  const inside = lines.map((x, i) => rule[i] || /^\s*\|.*\|\s*$/.test(x) || (x.includes('|') && rule[i + 1]));
  lines.forEach((x, i) => { if (!inside[i] && inside[i - 1] && x.includes('|')) inside[i] = true; });
  return lines.flatMap((x, i) => (rule[i] ? [] : [inside[i] ? tableRow(x) : x])).join('\n');
}
// Was beim Kopieren aus einer App, von einer Seite oder aus einer Mail mitkommt: Knöpfe, Zähler, Absender
const APP_LINE = rx(`^(?:${[
  'original[- ]?(?:audio|ton|sound)', 'оригинал\\p{L}* ?(?:аудио|звук)', '(?:bearbeitet|edited|изменено)(?: ?•.{0,20})?', '(?:• ?)?\\d{1,3} ?(?:wo|tg|нед|дн)\\.?(?: ?•.{0,20})?',
  '(?:übersetzung|transkript|kapitel|original|alle(?:s)?) (?:an)?zeigen', '(?:see|show|view|hide) (?:translation|transcript|original|more|less|all)', '(?:показать|скрыть) (?:перевод|ещ[её]|полностью|текст видео|оригинал)',
  '(?:… ?|\\.\\.\\. ?)?(?:mehr|weniger|more|less|ещ[её]|свернуть|развернуть)(?: (?:anzeigen|ansehen))?', 'kapitel|chapters|transkript|transcript|эпизоды|расшифровка(?: видео)?',
  'folgen|follow|following|gefolgt|abonnieren|abonniert|subscribed?|подписаться|вы подписаны|antworten|reply|ответить|gesponsert|sponsored', '(?:bezahlte partnerschaft|paid partnership).{0,40}',
  '(?:kommentieren|kommentar hinzufügen|add a comment|добавьте комментарий).{0,4}', 'alle (?:\\d[\\d.,]* )?kommentare ansehen', 'view all (?:\\d[\\d.,]* )?comments', '(?:посмотреть|показать) все комментарии.{0,10}',
  '(?:von|mit) meinem .{2,40} gesendet', 'gesendet (?:von|mit|aus) .{2,50}', 'sent (?:from|with|via) .{2,50}', '(?:get|holen sie sich) outlook .{2,20}', 'отправлено (?:с|из) .{2,40}',
  '(?:am|on) .{4,60}(?:schrieb|wrote).{0,80}:', '.{4,60}(?:пишет|написал\\p{L}*).{0,60}:', '-{2,} ?(?:forwarded message|ursprüngliche nachricht|original message|weitergeleitete nachricht|пересылаемое сообщение|пересланное сообщение).*',
  '(?:anfang der weitergeleiteten (?:nachricht|e-mail)|begin forwarded message|начало переадресованного сообщения):?',
  '(?:weitergeleitet(?:e nachricht)? von|forwarded(?: message)? from|переслано (?:из|от)|пересланное от) .{1,60}', '<[^<>]{4,40}>', '(?:bild|foto|video|sprachnachricht|audio|image|photo|sticker|gif) (?:weggelassen|omitted)', '(?:diese nachricht wurde gelöscht|this message was deleted|данное сообщение удалено)\\.?',
  'gefällt mir|kommentieren|teilen|like|comment|share|нравится|поделиться|комментировать|комментарии|\\d+ (?:mal )?geteilt|\\d+ (?:shares?|comments?|репост\\p{L}*)', '(?:weitere|vorherige|alle) kommentare ansehen', 'view (?:more|previous) comments', '\\P{L}*\\d[\\d.,]* ?[kк]',
  // Womit eine KI ihre Antwort beendet
  '(?:(?:would you like|do you want|want|shall i|should i|(?:möchtest|willst|magst) du|soll ich|хо(?:тите|чешь),?) .{5,160}\\?|let me know if .{5,120}|sag (?:mir )?(?:einfach |gern\\p{L}? )?bescheid.{0,120}).{0,4}',
].join('|')})$`, 'iu');
const MAIL_HEAD = /^\s*(?:von|from|an|to|cc|bcc|gesendet|sent|datum|date|betreff|subject|от|от кого|кому|дата|отправлено|тема)\s*:\s/iu;
const SUBJECT = /^\s*(?:betreff|subject|тема)\s*:\s*(?:(?:wg|aw|re|fwd?|antw?)\s*:\s*)*(?:rezept\s+(?=\S))?/i;
// „Maria Schmidt“ und darunter „· 2 Std. ·“ oder „вчера в 18:32“: wer das geschrieben hat
const AGO = '\\d{1,3} ?(?:sek|min|std|tg|wo|mon|tag(?:e|en)?|woche[n]?|monate?n?|jahre?n?|[hdw]|hrs?|mins?|days?|weeks?|months?|years?|ч|мин|дн|нед|мес|час\\p{L}*|дня|дней|недел\\p{L}*|месяц\\p{L}*)\\.?';
const POSTED = rx(`^(?:[·•] ?)+${AGO}(?: ?[·•])?$|^${AGO} ?[·•]$|^(?:gestern|heute|yesterday|today|вчера|сегодня) (?:um|at|в) \\d{1,2}:\\d{2}(?: ?(?:uhr|[ap]m))?(?: ?[·•])?$`, 'iu');
// Unter diesen Zeilen stehen nur noch Kommentare
const REACTIONS = /\n[ \t]*(?:alle reaktionen|all reactions|все реакции|alle (?:\d[\d.,]* )?kommentare ansehen|view all (?:\d[\d.,]* )?comments)[ \t]*:?[ \t]*\n[\s\S]*$/iu;
// „30 Min.“, „normal“, „24.05.2019“ unter dem Namen und „-“, „4“, „+“, „Portionen“: Kopf und Zähler einer Rezeptseite
const LEVEL = /^(?:\d{1,2} Std\.?\s*)?\d{1,3} Min\.?\s*\n\s*(?:simpel|normal|pfiffig)[ \t]*$/gim;
const STEPPER = rx(/^(?:(?:für|for|на|serves|makes|ergibt)[ \t]*\n\s*)?(?:[-–−]\s*\n\s*)?(\d{1,3})\s*\n\s*(?:\+\s*\n\s*)?(portion(?:en)?|person(?:en)?|servings?|порци\p{L}{1,3}|персон\p{L}{0,2})[ \t]*$/gimu);
function withoutApp(text) {
  const post = text.replace(REACTIONS, (all, at) => (at > 100 ? '' : all));
  const lines = post.replace(LEVEL, '').replace(STEPPER, '$1 $2').split('\n');
  const mail = lines.map((x) => MAIL_HEAD.test(x));
  const posted = lines.map((x) => POSTED.test(x.trim()));
  const own = lines.map((x, i) => posted[i] || APP_LINE.test(x.trim()) || (i < 6 && !!posted[i + 1] && words(x) <= 6 && !/\d/.test(x)));
  const top = lines.slice(0, 8).map((x) => x.trim());
  // „kochenmitlea“ über dem Beitrag, meist zweimal: der Name des Kontos
  const account = (x, i) => i < 8 && /^@?[\w.]{3,30}$/.test(top[i]) && (top.filter((y) => y === top[i]).length > 1 || own[i + 1] || own[i - 1]);
  if (!mail.some(Boolean) && !own.some(Boolean) && !top.some(account)) return lines.join('\n');
  return lines.flatMap((x, i) => {
    if (own[i] || account(x, i)) return [];
    return mail[i] && (mail[i - 1] || mail[i + 1]) ? (SUBJECT.test(x) ? [x.replace(SUBJECT, ''), ''] : []) : [x];
  }).join('\n');
}
// Fettschrift, Überschriften und Kästchen aus Chats, Notizen und Antworten einer KI: „*Zutaten:*“, „**Penne**“, „### Teig“, „- [x] Eier“
// Notizen aus Obsidian oder Notion: „tags: …“ über dem Text, „[[Quark|Magerquark]]“, „==160 °C==“, „> [!tip] Tipp“
const NOTE_TOP = /^\s*---[ \t]*\n(?=[\w-]+:)((?:(?:[\w-]+:|[ \t]+|-[ \t])[^\n]*\n){1,25}?)---[ \t]*\n/;
const copied = (text) => tables(withoutApp(chat(text.replace(/\r\n?/g, '\n').replace(NOTE_TOP, (all, top) => (measuresIn(top).length || HEADING_RE.some(([, re]) => top.split('\n').some((x) => re.test(x))) ? all : ''))).replace(CHAT_HEAD, ''))
  .replace(/!?\[\[(?:[^\]|\n]*\|)?([^\]\n]+)\]\]/g, '$1').replace(/==(\S(?:[^=\n]*\S)?)==/g, '$1').replace(/^([ \t]*>[ \t]*)\[!\w+\][+-]?[ \t]*(\S[^\n]*)?$/gm, (_, a, b) => (b ? `${a}${b.replace(/:$/, '')}:` : ''))
  .replace(/\*\*(\S(?:[^*\n]*[^\s*])?)\*\*|__(\S(?:[^_\n]*[^\s_])?)__/g, (_, a, b) => a ?? b)
  .replace(/(^|[\s(„"«])([*_])(\S(?:[^*_\n]*[^\s*_])?)\2(?=$|[\s.,;:!?)“"»])/gm, '$1$3')
  .replace(/\[([^\]\n]+)\]\(https?:[^)\s]+\)/g, '$1')
  .replace(/^[ \t]*#{1,6}[ \t]+(?=\S)/gm, '## ').replace(/^[ \t]*>+[ \t]?/gm, '').replace(/^([ \t]*)(?:[-*+•] )?\[[ xX✓✔☑]?\][ \t]+/gm, '$1- '));

// „Anzeige I Zimtschnecken mit Lotus Creme“: Hinter dem Wort steht oft schon der Name des Gerichts
const AD_FRONT = rx(/^\P{L}*(?:(?:un)?bezahlte )?(?:werbung|anzeige|reklame|реклама|advertisement|ad)\s*(?:[|/:•·–—-]+|I(?= ))\s*(?=\P{L}*\p{L})/iu);
const noAd = (line) => { const rest = line.replace(AD_FRONT, ''); return rest === line || !/^\P{L}*\p{Lu}\p{L}{2}/u.test(rest) || /codes?(?!\p{L})|rabatt|%|shop|link|@|partner|kooperation|sponsor|gutschein|unbezahlt|скидк|промокод/iu.test(rest) ? line : rest; };

// „Antwort auf @name DUBAI CHEESECAKE“ steht über Beiträgen, die auf einen Kommentar antworten
const REPLY = rx(/^\P{L}*(?:antwort (?:auf|an)|repl(?:y|ying) to|ответ(?:ить|ы)?(?: на(?: комментарий)?)?(?: пользовател\p{L}*)?|відповідь(?: користувач\p{L}*)?) @\S+\s*/iu);

const SPICES = rx(/^(?:(?:dry |all )?(?:seasonings?|spices)|(?:alle )?(?:gewürze|gewürzmischung)|(?:все )?(?:специи|приправы|спеції))$/iu);

function textRows(text, loose = false) {
  const rows = [];
  let gap = false;
  let para = 0;
  const all = dashNumbers(keycaps(unstick(unglue(plainLetters(loose ? String(text ?? '') : copied(String(text ?? '').replace(REPLY, ''))).normalize('NFC').replace(/ *\u2800[ \u2800]*/g, '\n')) // Manche Texte setzen „ü“ aus zwei Zeichen zusammen und eine leere Zeile aus einem unsichtbaren
    .replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n').replace(JUNK, (x) => x.slice(0, 60)).replace(FANCY, (x) => x.normalize('NFKC'))
    .replace(/(^|[\s–—:(-])З(?= ?(?:ст|ч|стол\p{L}*|чайн\p{L}*)\.? ?(?:л|ложк))/gmu, (all, a) => `${a}3`) // „З ст.л. цукор“: Der Buchstabe sieht aus wie eine 3
    .replace(/(\d) ?4(?=\. ?л(?:\P{L}|$))/gimu, '$1ч') // „Соль - 14.л“ meint „1ч.л“: Aus dem „ч“ wurde beim Tippen eine 4
    .replace(/(^|[\s(])od\. ?(?=[\p{L}\d½¼])/gu, '$1oder ').replace(/^(\P{L}*)n\. ?B\.? (\p{L}[^\n,]{1,40})$/gimu, '$1$2 (nach Belieben)').replace(/(\p{L}) n\. ?B\.?(?=[\s,)]|$)/gu, '$1 nach Belieben'))).split('\n')); // „n.B. Süße“, „6 TL San-apart od. 3 Pck. Sahnesteif“
  const short = loose ? [] : all.map(bare).filter((x) => x.length < 60);
  const behind = short.filter((x) => { const m = NAME_THEN(x); return m && (m[3] || m[4]) && m[0].length >= x.length - 12; }).length;
  const named = behind >= 2 && behind > short.filter((x) => STARTS_WITH_NUM.test(x)).length;
  for (const line of loose ? all : joined(sideBySide(all))) {
    const raw = /^\s*#/.test(line) ? line : noAd(unhyphen(noSmileys(line)).replace(LAST_TAGS, ''));
    const t = tidy(raw);
    if (!/[\p{L}\p{N}]/u.test(t) || /^\[\/?[a-z_-]{2,20}\]$/.test(t)) { gap = true; continue; } // auch Platzhalter wie „[line]“
    // Beim Teilen gehen Zeilenumbrüche verloren. Oft bleiben dort zwei Leerzeichen stehen
    const lost = (raw.length > 200 ? raw.trim().split(/[ \u00a0]{2,}/).map(tidy).filter(Boolean) : []).reduce((all, x) => { const last = all[all.length - 1]; if (last && /^\p{Lu}\p{L}*(?: \p{L}+){0,3}$/u.test(last) && /^\p{Ll}/u.test(x) && isAction(x) && !headingOf(last)) all[all.length - 1] = `${last} ${x}`; else all.push(x); return all; }, []); // „Am Schluss  mit dem Knethaken …“
    const far = !loose && /[^ \u00a0][ \u00a0]{5,}[^ \u00a0]/.test(raw) ? raw.split(/[ \u00a0]{5,}/).map(tidy).filter(Boolean) : [];
    const column = (x, k) => far.length === 2 && !k && !/\d/.test(x) && words(x) <= 4 && !headingOf(x) && !ENDS_EMOJI.test(x) && !(LOUD(x) && words(x) > 2) && !(COMPONENT.test(x) && parseIngredient(far[k + 1]).unit && parseIngredient(far[k + 1]).name) && STARTS_WITH_NUM.test(far[k + 1]); // „Мука      5 ст.л.“ ist eine Zeile
    if (far.length > 1 && lost.length <= 3 && !/https?:/.test(raw) && far.every((x) => /\p{L}{2}/u.test(x) && !AMOUNT_ONLY(x)) && !far.some(column)) lost.splice(0, lost.length, ...far, '', '', '');
    const inside = /^\s*[^\p{L}\p{N}\s(]\s*\(/u.test(t) && t.match(/^(\P{L}*?)\((\d[^()]{3,60})\)\P{L}*$/u); // „* (100 g Erdbeeren)“ in einer Aufzählung
    for (const list of lost.length > 3 ? lost.filter(Boolean).flatMap((x) => pieces(x, true)) : pieces(inside && parseIngredient(inside[2]).amount ? `${inside[1]}${inside[2]}` : t, false, named)) {
      para += 1;
      for (const piece of list.map((x) => x.replace(LAST_TAGS, '') || x).filter((x) => /[\p{L}\p{N}]/u.test(x))) { rows.push({ text: piece, gap, loose, para }); gap = false; }
    }
  }
  return loose ? joinAmounts(rows) : joinLayers(dotNumbers(joinNumbers(joinAmounts(joinShares(rows).flatMap(meatAbove)))));
}
// „Zutaten für 1 kg Hähnchenbrust“: Das Fleisch für die Marinade steht nur in der Überschrift
const FOR_MEAT = rx(`^(\\P{L}*(?:zutaten|ingredients|ингредиенты)) (?:für|for|на|для) ((?:${ABOUT} ?)?${NUM}(?: ?[-–] ?${NUM})? ?(?:kg|kilo|gr?|lbs?|pounds?|кг|гр?)\\.? [^\\d,;:()]{3,40}?)(\\P{L}*)$`, 'iu');
const MEAT = /hähnch|hühn|huhn|pute|rind|schwein|lamm|kalb|fleisch|steak|filet|keule|flügel|wings|schenkel|rippchen|ribs|lachs|fisch|garnele|shrimp|prawn|tofu|chicken|beef|pork|salmon|turkey|meat|кур[иоя]|мяс|свинин|говядин|рыб|индейк|крыл/iu;
function meatAbove(row, i, rows) {
  const m = row.text.match(FOR_MEAT);
  const [stem] = (m && MEAT.test(m[2]) && m[2].match(MEAT)) || [];
  if (!stem || rows.slice(i + 1, i + 25).some((r) => STARTS_WITH_NUM.test(bare(r.text)) && !NUMBERED.test(bare(r.text)) && !isAction(r.text) && r.text.toLowerCase().includes(stem.toLowerCase()) && words(r.text) <= 8)) return [row];
  return [{ ...row, text: `${m[1]}:` }, { ...row, text: m[2], gap: false }];
}
// „1 Den Teig kneten …“, „2 In die Form geben …“ gleich unter „Zubereitung“: Hinter den Nummern fehlt nur der Punkt
function dotNumbers(rows) {
  const at = rows.findIndex((r, i) => /^1 \p{Lu}/u.test(bare(r.text)) && rows.slice(Math.max(0, i - 2), i).some((x) => headingOf(x.text)?.sec === 'step'));
  if (at < 0) return rows;
  const run = [];
  for (let k = at; k < rows.length && k <= (run[run.length - 1] ?? at) + 14; k += 1) if (rx(`^${run.length + 1} \\p{Lu}`, 'u').test(bare(rows[k].text))) run.push(k);
  if (run.length < 2 || run.filter((k) => isAction(rows[k].text) || TIMED.test(rows[k].text)).length < run.length * 0.6) return rows;
  return rows.map((r, k) => (run.includes(k) ? { ...r, text: bare(r.text).replace(/^\d+/, '$&.') } : r));
}
const HASHTAG = rx(/#[\p{L}\p{N}_]+/gu);
export const readSource = (text) => ({ lines: label(textRows(text)), facts: {}, tags: (String(text ?? '').match(HASHTAG) || []).map((x) => x.slice(1)) });

// ---------- Rezeptseiten: Zutaten und Schritte aus dem Rezept-Block, Gruppen und Tipps aus dem Text der Seite
const fold = memo((s) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}+/gu, '')); // „Crème“ = „Creme“
const letters = memo((s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ''));
const BROKEN = /<\/?[a-z]+[^>]*>|style=|&(?:[a-z]{2,7}|#\d+);/i;
// „Für den Teig:100g Mehl (Type 550)50g Zucker2 Eier“: mehrere Zutaten ohne Trennung in einem Eintrag
const GLUED_ON = when(rx(/[\p{L}):*]\d.*[\p{L}):*]\d/u), `[\\p{L}):*]${NUM} ?(?:${UNIT})(?!\\p{L})`, 'giu');
const isGlued = (s) => s.length > 60 && (GLUED_ON(s) || []).length >= 2;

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
  let best = { hits: 0, groups: [], end: 0, start: 0 };
  texts.map((x, i) => (same(x, keys[0]) ? i : -1)).filter((i) => i >= 0).slice(0, 10).forEach((start) => {
    let group = '';
    const heading = (line) => { const h = STEP_NO.test(line) ? null : headingOf(line); if (h && (h.group || h.sec)) group = h.sec === 'end' && TOOLS.test(line) ? 'Utensilien' : h.group; return h; };
    lines.slice(Math.max(0, start - 9), start).forEach((line, k, all) => {
      if (!all.slice(0, k + 1).some((x) => headingOf(x)?.sec === 'ingr') || heading(line) || !group || !words(line) || BUTTON.test(line) || AMOUNT_ONLY(line)) return;
      // „Für das Backblech / Backpapier / Mürbeteig für Vanillekipferl / 280 g / Weizenmehl“: Die Gruppe steht direkt über der ersten Zutat
      group = words(line) <= 5 && line.length > 3 && /^\p{Lu}/u.test(line) && !NO_GROUP.test(line) && !UI.test(line) && !STEP_NO.test(line) ? line : '';
    });
    let at = start;
    let hits = 0;
    const groups = keys.map((key) => {
      const hit = texts.slice(at, at + 12).findIndex((x) => same(x, key));
      if (hit >= 0) { lines.slice(at, at + hit).forEach(heading); at += hit + 1; hits += 1; }
      return group;
    });
    if (hits > best.hits || (hits === best.hits && at === best.end)) best = { hits, groups, end: at, start }; // Bei gleichem Ende der spätere Anfang: Darüber stand das Wort nur im Text
  });
  return best.hits >= names.length * 0.7 ? best : { groups: [], end: 0, start: 0 };
}

// Manche Seiten tragen in ihren Rezept-Block nur die erste Liste ein („Zutaten für den Teig“). Steht gleich darunter „Zutaten für die
// Füllung“ mit eigenen Mengen, gehört sie dazu
function restOnPage(lines, end, items) {
  const part = (l) => { const h = headingOf(l); return h && !h.rest && h.group && !/^(?:step|tip|end)$/.test(h.sec) && (PART.test(h.group) || COMPONENT.test(h.group)); };
  const at = end ? lines.slice(end, end + 4).findIndex(part) : -1;
  if (at < 0) return [];
  const below = lines.slice(end + at, end + at + 60);
  const to = below.findIndex((l, i) => i && (STEP_NO.test(l) || /^(?:step|mixed|tip|end)$/.test(headingOf(l)?.sec)));
  if (to < 3) return [];
  const own = items.map(parseIngredient);
  const keys = own.map((x) => letters(x.name));
  const rows = label(textRows(below.slice(0, to).join('\n'), true)).filter((l) => l.kind === 'ingr' && l.must && l.group);
  const known = rows.filter((l) => keys.includes(letters(l.item.name))).length;
  const large = rows.filter((l) => l.item.amount >= 5); // Dasselbe Rezept noch einmal auf Englisch hat dieselben Mengen
  const again = large.length > 1 && large.filter((l) => own.some((x) => x.amount === l.item.amount)).length >= large.length * 0.6;
  return again || rows.filter((l) => l.item.amount).length < 2 || known > rows.length * 0.6 ? [] : rows.map(({ text, group }) => ({ text, group }));
}

// Ganze Sätze über das Gericht, keine Verweise („Quarksoufflé selber machen - so geht's“) und kein Gerede über die Seite
const isTip = (text) => /[.!)…”“"]\P{L}*$/u.test(text) && !SITE_TALK.test(text) && !CAPTION.test(text);
const SERVED_WITH = /(?:dazu|hierzu) (?:passt|passen|schmeckt|schmecken|gibt)|passt (?:gut|super|hervorragend|perfekt|auch) (?:zu|dazu)|(?:serve|goes well|pairs) with|подавайте|подают/iu;
const UI = /whatsapp|e-mail|newsletter|anmelden|registrier|einloggen|log ?in|sign ?up|cookie|datenschutz|kommentar|bewertung|sterne|drucken|speichern|teilen/iu;
function tipsOnPage(lines, about) {
  const out = [];
  const known = [...new Set(fold(about).match(/\p{L}{4,}/gu) || [])].filter((w) => !STEM_SKIP.test(w) && !MEAL.test(w));
  const fits = (s) => KITCHEN.test(s) || TIMED.test(s) || SERVED_WITH.test(s)
    || (fold(s).match(/\p{L}{4,}/gu) || []).some((w) => known.some((x) => w.startsWith(x.slice(0, Math.max(4, x.length - 1))) || w.endsWith(x) || (w.length > 5 && x.includes(w.slice(0, -1)))));
  let on = false;
  let first = false; // Der Satz gleich unter „Tipps“ zählt immer, die folgenden nur, wenn sie vom Gericht handeln
  let size = 0;
  lines.forEach((line) => {
    const h = headingOf(line);
    if (h) { on = h.sec === 'tip' || (on && !line.startsWith('## ')); first = h.sec === 'tip'; }
    const text = h ? h.rest : line;
    if (on && size < 1200 && words(text) >= 5 && isTip(text) && !NOISE.test(bare(text)) && !UI.test(text) && (first || fits(text))) { out.push(text); size += text.length; }
    if (text) first = false;
    if (h?.rest) on = false; // „Tipp: …“ gilt nur für diese eine Zeile
  });
  return out;
}

// Manche Seiten zerlegen jede Zutat in Stücke: „Чеснок“, „(средние дольки)“, „—“, „2 зуб.“
const LONE_NUMBER = rx(`^(?:${ABOUT} ?)?${NUM}(?: ?[-–] ?${NUM})?$`, 'iu');
const UNIT_THEN = when(rx(/^\p{L}{1,14}\.? ?\p{L}/u), `^(?:${UNIT})\\.? \\p{L}`, 'iu'); // „600“, „g Kalbfleisch, in Streifen“
const inOnePiece = (list) => list.reduce((all, x) => {
  const last = all[all.length - 1];
  if (last && (/(?:^|\s)[—–/-]$/.test(last) || (LONE_NUMBER.test(last) && !!UNIT_THEN(x)) || /^[—–/-]$/.test(x) || /^\([^()]*\)[.,;]?$/.test(x))) all[all.length - 1] = `${last} ${x}`; else all.push(x);
  return all;
}, []);
// Gestaltungsregeln der Seite, die zwischen die Schritte geraten sind: „padding: 12px 8px;“
const withoutCss = (list) => (list.some((x) => /^[^а-яё]*\{$/iu.test(x)) ? list.filter((x) => !/^(?:[^а-яёäöüß]*[{},]|[\w-]+: ?[^;]*;|\/\*|\*\/)$/iu.test(x)) : list);
// Verweise mitten in der Anleitung: „Смотрите мастер-класс … ЗДЕСЬ“, „Das Video findest du hier“
const LINK_OUT = rx(/^(?:смотрите (?:также|мастер|видео|ещё)|(?:see|read|watch) also|lies auch|mehr dazu)|👉\P{L}*(?:здесь|тут|hier|here)\P{L}*$/iu);
// Zutaten und Schritte des Rezept-Blocks geradeziehen, wenn die Seite sie falsch eingetragen hat
function tidyBlock(ingredients, method) {
  let items = ingredients;
  let steps = method;
  // „Творог“, „500 грамм“, „Яйцо“, „1 шт.“: Name und Menge als eigene Einträge
  if (items.filter((x) => AMOUNT_ONLY(bareAmount(x)[0])).length >= 3) items = joinAmounts([{ text: 'Zutaten:' }, ...items.map((text) => ({ text }))]).slice(1).map((x) => x.text);
  // „3-4 ст. л. - в тесто, остальное для панировки“ gehört zur Zutat davor
  items = items.reduce((all, x) => { if (all.length && PURPOSE_ONLY(x)) all[all.length - 1] += ` (${x})`; else all.push(x); return all; }, []);
  // Die ganze Zubereitung steht bei den Zutaten
  const told = steps.length ? -1 : items.findIndex((x, i) => i >= 2 && words(x) >= 6 && isAction(x) && isSentence(x));
  if (told > 0 && items.slice(told).filter((x) => words(x) >= 6).length >= Math.max(2, (items.length - told) * 0.6)) {
    steps = items.slice(told);
    items = items.slice(0, told).filter((x) => !(words(x) > 9 && isSentence(x) && !parseIngredient(x).amount));
  }
  // „1 Отварите овощи“ und darunter der Absatz dazu: ein Schritt
  const no = steps.map((x) => Number(x.match(/^(\d{1,2}) (?=\p{Lu})/u)?.[1] || 0));
  const run = no.filter(Boolean);
  if (run.length >= 3 && run.every((n, i) => n === i + 1)) {
    steps = steps.flatMap((x, i) => {
      if (no[i] && words(x) <= 9 && !/[.!?:]$/.test(x) && steps[i + 1] && !no[i + 1]) return [];
      const above = i && no[i - 1] && words(steps[i - 1]) <= 9 && !/[.!?:]$/.test(steps[i - 1]) && !no[i] ? `${steps[i - 1].replace(/^\d+ /, '')}. ` : '';
      return [`${above}${no[i] ? x.replace(/^\d+ /, '') : x}`];
    });
  }
  steps = steps.filter((x) => !LINK_OUT.test(x));
  return { items, steps: joined(steps) }; // Manche Seiten brechen die Schritte mitten im Satz um
}

// Manche Seiten tragen alle Rezepte zu einem Gericht hintereinander in denselben Block ein: Das erste zählt. Man erkennt sie daran,
// dass in einer sehr langen Liste mehrere Zutaten dreimal und öfter vorkommen
function firstRecipe({ items, steps }) {
  const names = items.map((x) => letters(parseIngredient(x).name));
  const often = new Set(names.filter((n) => n.length > 2 && names.filter((x) => x === n).length >= 3));
  const at = items.length < 40 || often.size < 4 ? -1 : names.findIndex((n, i) => n && names.indexOf(n) < i);
  if (at < 4) return { items, steps };
  const end = steps.findIndex((x) => /приятного аппетита|guten appetit|enjoy\P{L}*$/iu.test(x));
  return { items: items.slice(0, at), steps: end > 0 ? steps.slice(0, end + 1) : steps };
}

export function pageSource(page) {
  const r = page?.recipe || {};
  const lines = String(page?.text || '').split('\n').map(tidy).filter(Boolean);
  const prep = durationMinutes(r.prepTime);
  const facts = {
    title: tidy(r.name || page?.title).replace(/ [–—|-] смотреть видео онлайн.*$/iu, ''), description: tidy(r.description || page?.summary).slice(0, 600), yield: tidy(r.yield).slice(0, 80),
    prep, total: durationMinutes(r.totalTime) || (prep && prep + durationMinutes(r.cookTime)), nutrition: r.nutrition || null,
  };
  // „garlic (, minced ((Note 2)))“: Manche Seiten setzen Klammern und Kommas doppelt
  const clean = (v) => unhyphen(tidy(v)).replace(/ ?\(\s*,\s*/g, ' (').replace(/\(\(([^()]*)\)\)/g, '($1)').replace(/ +(?=[,)])/g, '');
  const usable = (list) => { const x = withoutCss((list || []).map(clean)).filter((v) => /\p{L}/u.test(v)); return x.some((v) => BROKEN.test(v)) ? [] : x; };
  const { items, steps: raw } = firstRecipe(tidyBlock(usable(inOnePiece((r.ingredients || []).map(clean))), usable(r.steps)));
  if (items.length < 2 || items.some(isGlued) || !items.some((x) => parseIngredient(x).amount)) {
    const told = String(page?.summary || '').length > 200 ? readSource(page.summary) : null; // Videos bei Odnoklassniki: Dort steht das ganze Rezept samt Zeilenumbrüchen in der Kurzbeschreibung
    return told && isWhole(told) ? { ...told, facts } : { lines: core(label(textRows(page?.text, true))), facts };
  }

  const rows = [];
  const found = groupsOnPage(items.map((x) => parseIngredient(x).name), lines);
  const own = items.map((x) => { const h = /:$/.test(x) || PART.test(x) ? headingOf(x) : null; return h && !h.rest ? h : null; }); // „For the marinade:“ in der Zutatenliste
  let group = '';
  items.forEach((text, i) => {
    const wanted = own.some(Boolean) ? own[i]?.group : found.groups[i];
    if (/^(?:un?tensilien|zubehör|equipment|küchen(?:geräte|helfer|utensilien)|kitchen tools|инвентарь|посуда)/iu.test(wanted || '')) return; // „Utensilien: Gratinform“
    if (wanted !== undefined && wanted !== group) { group = wanted; if (group) rows.push({ text: `${group}:`, kind: 'head', group, gap: true }); }
    const each = own[i] ? null : eachOf(text);
    if (!own[i]) (each ? [each[0], ...each[1]].filter(Boolean) : [text]).forEach((x) => rows.push({ text: x, kind: tinOf(x) && words(x) <= 4 ? 'text' : 'ingr', group, gap: !rows.length })); // „Springform 18 cm“ ist keine Zutat
  });
  const more = own.some(Boolean) ? [] : restOnPage(lines, found.end, items);
  if (more.length) {
    const first = !group && lines.slice(Math.max(0, found.start - 3), found.start).map((l) => headingOf(l)).filter((h) => h?.group && !h.rest).pop()?.group;
    if (first) { rows.forEach((x) => { x.group = first; }); rows.unshift({ text: `${first}:`, kind: 'head', group: first, gap: true }); }
    more.forEach((x) => { if (x.group !== group) { group = x.group; rows.push({ text: `${group}:`, kind: 'head', group, gap: true }); } rows.push({ text: x.text, kind: 'ingr', group, gap: false }); });
  }
  // Manche Seiten verlieren im Rezept-Block das erste Wort („Sie die Kartoffeln in der Schale …“). Im Text der Seite steht der ganze Satz
  const complete = (x) => {
    if (x.length < 20 || x.startsWith('## ')) return x;
    const hit = lines.find((l) => l.length > x.length && l.length <= x.length + 45 && l.endsWith(x));
    return hit && /^\p{Lu}[\p{L}-]*(?: [\p{L}-]+){0,3} $/u.test(hit.slice(0, hit.length - x.length)) ? hit : x;
  };
  const steps = raw.map(complete);
  // Manche Seiten tragen als Zubereitung nur ihre Einleitung ein. Sie steht über den Zutaten, die Anweisungen stehen darunter
  const intro = steps.length && found.start ? lines.findIndex((l) => letters(l).length > 30 && letters(steps[0]).startsWith(letters(l).slice(0, 60))) : -1;
  const below = intro >= 0 && intro < found.start ? lines.slice(found.end) : [];
  const teach = below.findIndex((l) => headingOf(l)?.sec === 'step');
  const told = teach >= 0 && below.slice(teach + 1, teach + 40).filter((l) => isAction(l) && !steps.some((x) => x.includes(l.slice(0, 40)))).length >= 3;
  if (told || !steps.some((x) => !x.startsWith('## '))) rows.push(...textRows(lines.slice(found.end).join('\n'), true));
  else {
    let sub = '';
    let hint = false; // „Hinweis der Redaktion:“ steht über dem nächsten Eintrag
    steps.flatMap((x) => { const all = numbered(x); return all.length > 2 ? all : [x]; }).flatMap((x, k) => (x.length > 600 ? pieces(x).flat() : [x]).map((y) => [y, 1000 + k])).forEach(([x, para], i, { length }) => {
      const h = headingOf(x);
      if (h && !h.rest) { sub = h.group; hint = h.sec === 'tip'; if (sub) rows.push({ text: `${sub}:`, kind: 'head', group: sub, gap: true }); return; }
      if (/:$/.test(x) && i < length - 1 && words(x) <= 20 && !isAction(x) && !TIMED.test(x)) return; // „Пошаговое приготовление блинов с фото:“
      // „Warum zerbrechen Vanillekipferl so leicht?“ steht auf der Seite darüber: eine Antwort, kein Schritt
      const above = lines[lines.findIndex((l) => l.startsWith(x.slice(0, 60))) - 1] || '';
      const answer = i > 0 && /\?$/.test(above) && words(above) <= 14; // „Wie macht man Gulasch?“ über dem ersten Schritt ist die Überschrift
      rows.push({ text: x, kind: hint || answer || TIP_LINE.test(bare(x)) ? 'tip' : 'step', group: sub, gap: !i, para });
      hint = false;
    });
    tipsOnPage(lines.slice(found.end), `${facts.title} ${items.join(' ')}`).filter((x) => !steps.some((y) => y.includes(x))).forEach((text, i) => rows.push({ text, kind: 'tip', gap: !i }));
  }
  return { lines: core(label(rows)), facts };
}

// So bekommt die KI die Vorlage: jede Zeile mit Nummer, Absätze bleiben sichtbar
export const numberedText = (src) => src.lines.map((l) => `${l.gap ? '\n' : ''}${l.n}| ${l.text}`).join('\n').trim();

// ---------- Prüfen, was die KI geliefert hat
const STEM_SKIP = rx(/^(?:in|im|an|am|zu|es|er|sie|ist|sind|wird|werden|auch|euch|euer|eure[nmrs]?|mein(?:e[nmrs]?)?|dein(?:e[nmrs]?)?|sein(?:e[nmrs]?)?|mich|dich|sich|hier|aber|wenn|dass|doch|nicht|kann|ganz|gern|viel|paar|also|immer|jetzt|heute|this|that|your|have|just|like|then|when|what|will|them|they|here|also|only|very|make|eine?[nmrs]?|und|oder|mit|für|auf|aus|bei|den|der|die|das|dem|des|von|vom|zum|zur|ins|alle[sn]?|dann|noch|nach|etwas|mehr|sehr|frische?[rsn]?|große?[rsn]?|kleine?[rsn]?|the|and|with|into|from|some|of|to|or|in|a|large|small|fresh|для|или|свеж\p{L}*)$/iu);
const stems = memo((s) => [...new Set((s.normalize('NFC').toLowerCase().match(/\p{L}+/gu) || []).filter((w) => w.length > 1 && !STEM_SKIP.test(w)).map((w) => fold(w).slice(0, 5)))]);
const wordSet = memo((s) => new Set(fold(s).match(/\p{L}+/gu) || []));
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
const content = (l) => !!l && l.kind !== 'noise' && l.kind !== 'head';

// Sprache einer Zeile an den kleinen Wörtern erkennen, '' wenn unklar. Manche Texte enthalten dasselbe Rezept zweimal
const SMALL = {
  de: new Set('und der die das den dem mit für auf aus bei zum zur im eine ein einen ist sind wird werden lassen geben etwa dann noch nach bis oder nicht'.split(' ')),
  en: new Set('the and with for of to until into then about or not is are it from over your you an at this'.split(' ')),
};
const tongue = memo((text) => {
  if (/[а-яё]{3}/iu.test(text)) return 'ru';
  const list = String(text).toLowerCase().match(/\p{L}+/gu) || [];
  const count = (set) => list.filter((w) => set.has(w)).length;
  const [de, en] = [count(SMALL.de) + (/[äöüß]/i.test(text) ? 1 : 0), count(SMALL.en)];
  return de > en + 1 ? 'de' : en > de + 1 ? 'en' : '';
});

// Woran man die Sprache erkennt. „Butter“, „Curry“ und „in“ gibt es in beiden
const GERMAN = rx(/[äöüß]|(?:^|[^\p{L}])(?:zutaten|zubereitung|mehl|zucker|salz|pfeffer|prise|minuten|backofen|ofen|pfanne|topf|teig|mit|und|oder|der|die|das|den|dem|ein|eine|auf|nach|bei|zehen?|eier|milch|zwiebeln?|knoblauch|wasser|sahne|käse|nudeln|reis|kartoffeln?|geben|lassen|kochen|backen|servieren)(?!\p{L})/giu);
const ENGLISH = rx(/(?:^|[^\p{L}])(?:the|and|with|for|of|or|until|into|ingredients|flour|sugar|salt|pepper|eggs?|milk|onions?|garlic|water|cream|cheese|chicken|beef|rice|potato(?:es)?|oil|bake|oven|minutes|tablespoons?|teaspoons?|tbsps?|tsps?|cups?|chopped|add|stir|mix|cook|heat|serve)(?!\p{L})/giu);
// Türkisch hat auch „ö“ und „ü“, verrät sich aber an „ı“, „ş“ und „ğ“
const turkish = (text) => (text.match(/\p{L}*[ışğİŞĞ]\p{L}*/gu) || []).length > (text.match(/\p{L}+/gu) || []).length * 0.15;
export const germanAndEnglish = (text) => [GERMAN, ENGLISH].map((re) => (turkish(text) ? 0 : (text.match(re) || []).length));

// Sprache jeder Zeile. Kurze Zeilen („Set aside.“) richten sich nach ihren Nachbarn
function tongues(lines) {
  const own = lines.map((l) => tongue(l.text));
  const next = (i, dir) => { for (let k = i + dir; own[k] !== undefined && Math.abs(k - i) <= 6; k += dir) if (own[k]) return own[k]; return ''; };
  return new Map(lines.map((l, i) => { const [a, b] = own[i] ? [own[i], own[i]] : [next(i, -1), next(i, 1)]; return [l, a === b || !b ? a : a ? '' : b]; }));
}

// Sprache der ganzen Vorlage. Die KI nennt manchmal die Sprache ihrer Antwort, darum zählt zuerst, was da steht. '' = unbekannt
export function languageOf(src, data, lang = 'de') {
  const count = { de: 0, en: 0, ru: 0 };
  // Zuerst zählt das Rezept selbst: Auf einer englischen Seite können deutsche Kommentare stehen
  const [recipe, must] = [(l) => l.sure || (l.kind === 'step' && !l.loose), (l) => l.must].map((test) => src.lines.filter(test));
  const texts = (recipe.length >= 3 ? recipe : must.length >= 3 ? must : src.lines.filter(content)).map((l) => l.text);
  texts.forEach((text) => { const x = tongue(text); if (x) count[x] += 1; });
  const [[first, most], [, second]] = Object.entries(count).sort((a, b) => b[1] - a[1]);
  if (most >= 2 && most >= second * 2) return first;
  const told = String(data?.language || lang).toLowerCase().slice(0, 2);
  const names = (Array.isArray(data?.ingredients) ? data.ingredients : []).map((i) => i?.name).filter(Boolean);
  // Steht kaum ein Name so in der Vorlage, ist es eine Übersetzung
  const said = (Array.isArray(data?.steps) ? data.steps : []).filter((s) => tongue(String(s?.text || '')) === lang).length;
  const translated = (names.length >= 3 && names.filter((x) => overlap(x, texts.join(' ')) > 0).length < names.length * 0.6) || (!count[lang] && said > 1); // oder die Schritte sind übersetzt, nur die Namen nicht
  // Reine Zutatenlisten haben kaum kleine Wörter: Dann zählen alle bekannten Wörter der Vorlage. Nennt die KI eine Sprache, die
  // hier niemand kennt (Türkisch, Italienisch), stimmt das
  if (!most && (told === lang || told in count)) {
    const [de, en] = germanAndEnglish(texts.join(' '));
    const found = Math.abs(de - en) >= 3 && Math.max(de, en) > Math.min(de, en) * 2 ? (de > en ? 'de' : 'en') : '';
    if (found && !(translated && found === lang)) return found;
  }
  return told === lang && translated ? '' : told;
}

// Texte, die die KI in der Originalsprache stehen ließ: Kyrillisches in einem deutschen Rezept, Sätze und Namen, die wörtlich so in der
// Vorlage stehen. „Mozzarella“ heißt überall so, darum zählen Namen nur, wenn es die meisten betrifft
const CYRILLIC = /[а-яёіїєґ]{3}/iu;
const ENGLISH_FOOD = rx(/(?:^|[^\p{L}])(?:powder|garlic|onions?|flour|sugar|salt|pepper|oil|milk|chicken|beef|pork|fresh|ground|juice|lemons?|eggs?|water|breasts?|thighs?)(?!\p{L})/iu); // „Garlic Powder“
export function leftAlone(recipe, src, lang) {
  const all = src.lines.map((l) => l.text).join(' ');
  const same = (text, least) => stems(text || '').length >= least && overlap(text, all) >= 0.9;
  const alone = recipe.ingredients.filter((i) => same(i.name, 1)).length;
  const names = alone >= 4 && alone >= recipe.ingredients.length * 0.6;
  const spots = [];
  const look = (o, key, least = 0) => { if ((lang !== 'ru' && CYRILLIC.test(o[key] || '')) || (least && same(o[key], least))) spots.push([o, key]); };
  look(recipe, 'title', names ? 2 : 0);
  look(recipe, 'description', 4);
  recipe.ingredients.forEach((i) => ['unit', 'name', 'note', 'group'].forEach((key) => look(i, key, key !== 'unit' && (names || (key === 'name' && lang !== 'en' && ENGLISH_FOOD.test(i.name))) ? 1 : 0)));
  recipe.steps.forEach((s) => look(s, 'text', 4));
  return spots;
}

const WORD_NUMBERS = [[0.5, 'halbe[rsn]?|half|пол\\p{L}*'], [1, 'eine?[nmrs]?|an?|one|один|одна|одну|одно'], [1.5, 'anderthalb|eineinhalb|полтор[аы]'], [2.5, 'zweieinhalb'], [2, 'zwei|two|два|две|beide'], [3, 'drei|three|три'], [4, 'vier|four|четыре'], [5, 'fünf|five|пять'], [6, 'sechs|six|шесть'], [8, 'acht|eight|восемь'], [10, 'zehn|ten|десять'], [12, 'dutzend|dozen|zwölf']]
  .map(([n, w]) => [n, rx(`(?:^|[^\\p{L}])(?:${w})(?!\\p{L})`, 'iu'), rx(`^(?:${w}) (?!(?:paar|wenig|bisschen|bißchen|little|few|bit|couple)(?!\\p{L}))`, 'iu')]);
// „eine halbe Zwiebel“ → „0.5 Zwiebel“, „zwei Eier“ → „2 Eier“, „полстакана воды“ → „0.5 стакана воды“. Nur für Zeilen, die sicher
// Zutaten sind: „Ein Traum für alle Schokofans“ ist keine Mengenangabe
function spelled(text) {
  const s = bare(text).replace(/(\p{L})(?:[\s,—–:-]+)пол(?:овин[ау])? ?(?=(?:ч|ст)[.\s]|чайн|стол|стак)/iu, '$1 — 0.5 ');
  const half = s.replace(/^(?:(?:eine?[nmrs]? |an? )?(?:halbe[rsn]?|half)(?: an?)? |половинк[ауи] (?=\p{L})|пол(?:овин[ау])? ?(?=(?:стак|чайн|стол|ст\.|ч\.|литр|кило|кг|пач|пуч|банк|голов|луков|лимон)))/iu, '0.5 ');
  if (half !== s) return half;
  const part = s.match(/^((?:\p{L}+ )?\p{L}*(?:saft|abrieb|schale|zesten?|juice|zest|сок|цедра)(?: (?:von|of|from))?) (einer|eines|einem|an?|одного|одной) (halben |half (?:an? )?)?(?=\p{L})(.+)$/iu) || s.match(/^((?:\p{L}+ )?(?:juice|zest|сок|цедра)(?: (?:of|from))?) (half (?:an? )?|половин[ыа] )()(?=\p{L})(.+)$/iu);
  if (part) return `${part[1]} ${part[3] || /^(?:half|пол)/i.test(part[2]) ? 0.5 : 1} ${part[4]}`;
  const what = s.match(/^((?:zum|zur|for|для) \p{L}{4,}) (?=\p{L})(.+)$/iu);
  const [n, , first] = WORD_NUMBERS.slice(1).find(([, , re]) => re.test(what ? what[2] : s)) || [];
  return n ? `${what ? `${what[1]} ` : ''}${(what ? what[2] : s).replace(first, `${n} `)}` : s;
}
const ALONE_UNIT = rx(`^(?:${ALONE})$`, 'iu');
const ALONE_RE = rx(`(?:^|[^\\p{L}])(?:${ALONE})(?!\\p{L})`, 'iu');
// Alle Zahlen einer Zeile, auch ausgeschrieben („zwei Eier“) und versteckt („eine Prise“)
const ALL_NUMBERS = rx(NUM, 'giu');
export const numbersIn = memo((text) => {
  const out = (text.match(ALL_NUMBERS) || []).map(toNumber);
  WORD_NUMBERS.forEach(([n, re]) => { if (re.test(text)) out.push(n); });
  if (ALONE_RE.test(text)) out.push(1);
  return out;
});
const has = (text, n) => numbersIn(text).some((x) => near(n, x));
const middle = (i) => (i.amount + i.amountMax) / 2;
const sameAmount = (n, item) => near(n, item.amount) || (item.amountMax > 0 && (near(n, item.amountMax) || near(n, middle(item)) || (n > item.amount && n < item.amountMax)));
const WEIGHT = { g: 1, kg: 1000, mg: 0.001 };
const VOLUME = { ml: 1, cl: 10, dl: 100, l: 1000 };
const FOREIGN = { oz: 28.35, lb: 453.6, floz: 29.57, pint: 473, quart: 946, gallon: 3785, stick: 113, cup: 240, tbsp: 15, tsp: 5 };
const EXACT_UNIT = /^(?:g|kg|mg|ml|cl|dl|l|tbsp|tsp|cup|oz|lb|floz|pint|quart|gallon)$/;
// „8 oz“ → 227 g, „0,5 kg“ → 500 g: von der KI umgerechnete Mengen gelten, wenn sie ungefähr stimmen
function converted(i, item) {
  const { id } = unitOf(i.unit);
  const metric = WEIGHT[id] || VOLUME[id];
  if (!metric || !i.amount || !item.amount || id === item.id) return false;
  const own = WEIGHT[id] ? WEIGHT[item.id] : VOLUME[item.id];
  if (own) return sameAmount((i.amount * metric) / own, item);
  if (!FOREIGN[item.id]) return false;
  const ratio = (i.amount * metric) / (item.amount * FOREIGN[item.id]);
  const most = item.amountMax ? item.amountMax / item.amount : 1;
  return /^(?:cup|tbsp|tsp)$/.test(item.id) ? ratio > 0.1 && ratio < 1.7 * most : ratio > 0.8 && ratio < 1.25 * most;
}
// Passt die Menge der KI zu einer Menge der Vorlage? 2: Zahl und Einheit, 1: nur die Zahl, 0: gar nicht
function fit(i, item) {
  if (!i.amount || !item?.amount) return 0;
  if (converted(i, item)) return 2;
  if (!sameAmount(i.amount, item)) return 0;
  const { id } = unitOf(i.unit);
  return id === item.id || (!EXACT_UNIT.test(id) && !EXACT_UNIT.test(item.id)) ? 2 : 1;
}

// Mehrere Mengen in einer Zeile („300g Nudeln 1 Zwiebel 2-3 EL Öl“), je mit ihrem Stück Text
const PARTS = new WeakMap();
function partsOf(l) {
  if (!PARTS.has(l)) PARTS.set(l, splitAmounts(l.text).slice(1).map((text) => ({ ...parseIngredient(text), text })).filter((x) => x.amount));
  return PARTS.get(l);
}
// Alle Mengen einer Zeile, auch die in Klammern: „1 (28 ounce) can“
const AMOUNTS = new WeakMap();
function amountsOf(l) {
  if (!AMOUNTS.has(l)) AMOUNTS.set(l, [...(l.item?.amount ? [l.item] : []), ...partsOf(l), ...measuresIn(l.text)]);
  return AMOUNTS.get(l);
}
const onlyOne = (l) => l.item?.amount > 0 && partsOf(l).length < 2;
const fitOf = (i, l) => Math.max(0, ...amountsOf(l).map((x) => fit(i, x)), i.amount && has(l.text, i.amount) ? 1 : 0);
const named = (i, l) => Math.max(overlap(i.name, l.text), l.kind === 'ingr' && overlap(l.item?.name || l.text, i.name) > 0 ? 0.5 : 0);

// Gleiche Sprache: Zu welcher Zeile gehört die Zutat? Meist stimmt die Angabe der KI. Sonst zählt, wo Name und Menge am besten passen.
// trust: Die übrigen Angaben der KI stimmen, dann gilt ihre Zeile auch bei anderem Wortlaut. used: Zeile → Zutaten daraus. null: steht nirgends.
function lineOf(i, lines, trust, used) {
  let best = null;
  let top = 0;
  const first = stems(i.name);
  lines.forEach((l) => {
    const own = l.n === i.line;
    const name = named(i, l);
    const hit = fitOf(i, l);
    // Anderer Wortlaut („Knobi“, „Knoblauch“): nur in der genannten Zeile, und die Menge darf nicht dagegen sprechen
    const meant = own && content(l) && (i.amount ? hit && (trust || l.kind === 'ingr') : trust && !onlyOne(l));
    if (!meant && !(name && (own || l.kind !== 'head'))) return;
    // Nennt die Zeile gar keine Menge („Zwiebel“), spricht auch nichts dagegen
    const amount = !i.amount ? 0 : hit ? [0, 0.7, 1.5][hit] : numbersIn(l.text).length ? 0 : 0.8;
    // „200 g Mehl“ für den Teig und noch einmal für die Streusel können beide aus „400 g Mehl“ stammen
    const mates = used.get(l) || [];
    const left = onlyOne(l) && unitOf(i.unit).id === l.item.id ? (l.item.amountMax || l.item.amount) - mates.reduce((sum, x) => sum + x.amount, 0) : 0;
    const share = !hit && i.amount > 0 && i.amount <= left * 1.02 ? 0.5 : 0;
    const again = mates.length > 0 && !share && ((i.amount > 0 && onlyOne(l)) || mates.some((x) => letters(x.name) === letters(i.name)));
    const whole = first.length && l.kind === 'ingr' && [...wordSet(l.item?.name || l.text)].some((w) => w.startsWith(first[0])) ? 0.3 : 0; // „Zucker“ ist nicht „Vanillezucker“
    const score = name * 2 + whole + amount + share + (l.kind === 'ingr' ? 1.5 : 0) + (own ? 1.2 : 0) + (i.group && l.group && related(i.group, l.group) ? 0.2 : 0)
      - (l.kind === 'noise' ? 1 : 0) - (again ? 1.2 : 0) - Math.min(0.15, Math.abs(l.n - i.line) * 0.01);
    if (score > top) { top = score; best = l; }
  });
  return best;
}

// „400 g Mehl“, von der KI auf Teig und Streusel verteilt: Ergeben gleichnamige Zutaten zusammen genau die Menge einer Zeile,
// gehören sie alle zu ihr. Liefert Zutat → Zeile
function splitUp(told, lines, sameLang) {
  const out = new Map();
  const names = new Map();
  told.filter((i) => i.amount).forEach((i) => { const key = `${letters(i.name)}|${unitOf(i.unit).id}`; names.set(key, [...(names.get(key) || []), i]); });
  names.forEach((same) => {
    if (same.length < 2) return;
    const sum = same.reduce((n, i) => n + i.amount, 0);
    const line = lines.find((l) => l.kind === 'ingr' && onlyOne(l) && fit({ ...same[0], amount: sum }, l.item) === 2 && near(sum, l.item.amount) && (sameLang ? overlap(l.item.name, same[0].name) >= 0.5 : same.some((i) => i.line === l.n)));
    if (line) same.forEach((i) => out.set(i, line));
  });
  return out;
}

// Andere Sprache: Namen lassen sich kaum vergleichen. Die genannte Zeile, die Menge und die Reihenfolge ergeben zusammen die
// beste Zuordnung, auch wenn einzelne Angaben der KI danebenliegen. Liefert je Zutat eine Zeile oder null.
function align(told, lines) {
  const rows = lines.filter((l) => l.kind === 'ingr' || (content(l) && told.some((i) => i.line === l.n)));
  const score = (i, l) => {
    const hit = fitOf(i, l);
    const counted = l.item?.amount > 0;
    const amount = i.amount ? (hit ? [0, 0.5, 2.2][hit] : counted ? -1.3 : ALONE_UNIT.test(i.unit) ? 0.5 : 0) : counted ? -0.7 : 0.6;
    return (i.line === l.n ? 1.6 : 0) + (overlap(i.name, l.text) > 0 ? 1.2 : 0) + amount + (l.kind === 'ingr' ? 0.1 : -0.3);
  };
  // „Salz, Pfeffer“, „1 tsp each salt, cumin and paprika“: mehrere Zutaten aus einer Zeile
  const several = (l) => !onlyOne(l) || /[,;+&]|(?:^|[^\p{L}])(?:each|and|und|je|jeweils|и|по|et|e|y|ve|i)(?!\p{L})/iu.test(l.text);
  const top = Array.from({ length: told.length + 1 }, () => new Array(rows.length + 1).fill(0));
  const move = Array.from({ length: told.length + 1 }, () => new Array(rows.length + 1).fill(''));
  for (let a = 1; a <= told.length; a += 1) {
    for (let b = 1; b <= rows.length; b += 1) {
      const x = score(told[a - 1], rows[b - 1]);
      const ways = [[top[a - 1][b], 'skip'], [top[a][b - 1], 'left'], [x > 0 ? top[a - 1][b - 1] + x : -1, 'take'], [x > 0 && several(rows[b - 1]) ? top[a - 1][b] + x - 0.1 : -1, 'share']];
      const [value, way] = ways.reduce((p, q) => (q[0] > p[0] ? q : p));
      top[a][b] = value;
      move[a][b] = way;
    }
  }
  const out = told.map(() => null);
  for (let a = told.length, b = rows.length; a > 0 && b > 0;) {
    const way = move[a][b];
    if (way === 'take' || way === 'share') out[a - 1] = rows[b - 1];
    if (way !== 'left') a -= 1;
    if (way === 'left' || way === 'take') b -= 1;
  }
  // Andere Reihenfolge als in der Vorlage: Dann gilt die genannte Zeile, wenn die Menge passt, sonst eine freie Zeile mit genau dieser Menge
  told.forEach((i, k) => {
    if (out[k]) return;
    const own = lines[i.line - 1];
    if (content(own) && (i.amount ? fitOf(i, own) === 2 : !onlyOne(own))) { out[k] = own; return; }
    const free = i.amount ? rows.filter((l) => l.kind === 'ingr' && !out.includes(l) && fitOf(i, l) === 2) : [];
    if (free.length === 1) [out[k]] = free;
  });
  // Stehen zwischen zwei zugeordneten Zutaten genau so viele freie Zeilen wie Zutaten übrig sind, gehören sie der Reihe nach zusammen
  for (let k = 0; k < told.length; k += 1) {
    if (out[k]) continue;
    let end = k;
    while (end < told.length && !out[end]) end += 1;
    const free = rows.filter((l) => l.kind === 'ingr' && l.must && !out.includes(l) && l.n > (out[k - 1]?.n ?? 0) && l.n < (out[end]?.n ?? Infinity));
    if (free.length === end - k) free.forEach((l, x) => { out[k + x] = l; });
    k = end;
  }
  return out;
}

const ENGLISH_UNIT = /^(?:cups?|cloves?|cans?|tins?|pinch(?:es)?|pieces?|slices?|bunch(?:es)?|handfuls?|sprigs?|packs?|packages?|packets?|jars?|dash(?:es)?|leaf|leaves|stalks?|heads?)$/i;
// Die Einheit der Vorlage in der Sprache der App. „Zehe“ der KI bleibt für „3 Zehen“ und für „3 Knoblauchzehen“
function unitFor(i, item, lang, sameLang, backed) {
  const { id } = unitOf(i.unit);
  if (unitLabel(item.id, lang)) return unitLabel(item.id, lang);
  if (item.id && id === item.id) return !sameLang && lang !== 'en' && ENGLISH_UNIT.test(i.unit) ? unitName(id, lang) || i.unit : i.unit;
  if (item.unit && sameLang) return lang === 'de' ? capital(item.unit) : item.unit;
  if (item.unit) return /^(?:cup|jar)$/.test(id) && item.id === 'cup' ? i.unit : unitName(item.id, lang) || (EXACT_UNIT.test(id) ? item.unit : i.unit || item.unit); // „bardak“ ist Glas oder Tasse
  return EXACT_UNIT.test(id) && !backed && !(/^(?:g|ml)$/.test(id) && item.amount >= 20) ? '' : i.unit; // „75 weiche Butter“ sind Gramm
}
// Steht die Menge der KI in einer anderen Zeile, etwa in einem Schritt? („150 g Knollensellerie würfeln“)
const backedBy = (i, lines, sameLang) => i.amount > 0 && lines.some((l) => content(l) && (!sameLang || named(i, l) >= 0.5) && measuresIn(l.text).some((x) => x.id === unitOf(i.unit).id && sameAmount(i.amount, x)));
// Manche Seiten verlieren alle Einheiten („Говядина — 500“, „Сахар — 20“). Dann gilt das Gramm der KI auch bei kleinen Zahlen
const unitless = (lines) => lines.filter((l) => l.kind === 'ingr' && !l.item?.unit && l.item?.amount >= 50).length >= 3;

// Menge und Einheit mit der Zeile der Vorlage abgleichen: Bereiche bleiben Bereiche, Erfundenes fällt weg. mates: alle Zutaten aus dieser Zeile
// certain: Die Zeile gehört sicher zu dieser Zutat
function checkAmount(i, line, mates, lines, lang, sameLang, certain) {
  const { id } = unitOf(i.unit);
  const mine = (x) => !sameLang || !x.text || related(i.name, x.text);
  const from = (x) => metric({ ...i, amount: x.amount, amountMax: x.amountMax, about: x.about, unit: unitFor(i, x, lang, sameLang, !x.id && (backedBy({ ...i, amount: x.amount, amountMax: x.amountMax }, lines, sameLang) || unitless(lines))) }, lang);
  if (i.amount) {
    if (mates.length > 1 && onlyOne(line)) { // auf mehrere Gruppen aufgeteilt
      const same = mates.filter((y) => unitOf(y.unit).id === id);
      const sum = same.reduce((n, y) => n + y.amount, 0);
      if (same.length > 1 && (near(sum, line.item.amount) || near(sum, line.item.amountMax))) return { ...i, amountMax: 0 };
    }
    const all = amountsOf(line).map((x) => ({ x, hit: fit(i, x), mine: mine(x) })).filter((y) => y.hit).sort((a, b) => b.mine - a.mine || b.hit - a.hit || (b.x.id === id) - (a.x.id === id));
    const [best] = all;
    if (best) {
      const { x } = best;
      const cups = fromCups(i, x, line.text, lang);
      if (cups) return cups;
      const even = (n) => (lang !== 'en' && /^(?:g|ml)$/.test(id) && n >= 20 ? evenly(n) : n); // „453,59 g“ aus „1 pound“
      if (converted(i, x)) return { ...i, amount: even(i.amount), amountMax: i.amountMax > i.amount ? even(i.amountMax) : 0, about: i.about || x.about || /^(?:cup|tbsp|tsp)$/.test(x.id) || even(i.amount) !== i.amount, note: lang === 'en' ? i.note : noOunces(i.note) };
      if (x !== line.item && !x.text) return { ...i, amountMax: x.amountMax, about: i.about || !!line.item?.about }; // „1 Dose (400 g)“ als 400 g
      return from(x);
    }
    if (has(line.text, i.amount)) return { ...i, amountMax: i.amountMax > i.amount && has(line.text, i.amountMax) ? i.amountMax : 0 };
    if (!amountsOf(line).length && backedBy(i, lines, sameLang)) return i;
  }
  if (!certain) return i;
  // Falsche oder keine Menge: Es gilt, was in der Zeile steht
  const own = onlyOne(line) ? line.item : partsOf(line).find((x) => sameLang && mine(x));
  if (own?.amount && (i.amount || !mates.some((y) => y !== i && y.amount))) return from(own);
  return { ...i, amount: 0, amountMax: 0, about: false, unit: i.amount ? '' : i.unit };
}

// Fotos: Es gibt keinen Text zum Vergleichen. Die KI schreibt zu jeder Zutat erst die Zeile ab, wie sie dasteht (raw). Daraus liest die
// App die Menge noch einmal selbst, so bleibt „2–3 EL“ ein Bereich. Ohne abgeschriebene Menge gilt die Antwort der KI
export function checkCopied(all, { lang = 'de', language = lang } = {}) {
  // Überlappen sich die Fotos, steht dieselbe Zeile zweimal da
  const list = all.filter((i, k) => !tidy(i.raw) || !all.some((x, y) => y < k && ['raw', 'name', 'group', 'amount'].every((key) => tidy(x[key]) === tidy(i[key]))));
  const copies = new Map();
  list.forEach((i) => { const text = tidy(i.raw); if (text && !copies.has(text)) copies.set(text, { n: copies.size + 1, text, kind: 'ingr', item: parseIngredient(spelled(text)) }); });
  const lines = [...copies.values()];
  const plain = list.map(({ raw, ...i }) => ({ ...i, amount: Number(i.amount) || 0, amountMax: Number(i.amountMax) || 0, unit: tidy(i.unit), name: tidy(i.name) }));
  return plain.map((i, k) => {
    const line = copies.get(tidy(list[k].raw));
    if (!line?.item?.amount) return i;
    const checked = checkAmount(i, line, plain.filter((_, x) => copies.get(tidy(list[x].raw)) === line), lines, lang, language === lang, true);
    return checked.amount ? checked : i;
  });
}

// Steht im Zusatz nur noch einmal dieselbe Menge?
const repeats = (i) => { const x = parseIngredient(`${i.note} x`); return x.name === 'x' && !x.note && x.amount > 0 && near(x.amount, i.amount) && near(x.amountMax, i.amountMax) && (!x.id || x.id === unitOf(i.unit).id); };
// „Zwiebel(n)“ und „Ei(er)“ auflösen
const plural = (name, amount) => name.replace(/\((n|en|e|er|r|s|es)\)/gi, (_, end) => (amount > 1 ? end : '')).replace(/(\p{L})\/(n|en|e)(?!\p{L})/gu, (_, last, end) => (amount > 1 ? last + end : last));
const read = (line) => (line.item?.amount ? line.item : parseIngredient(spelled(line.text)));
// „Zwiebel in feine Streifen geschnitten“, „garlic finely chopped“: auch ohne Komma ein Zusatz
const HOW_DONE = '(?:(?:sehr|fein|grob|klein|dünn|frisch|gut|finely|roughly|coarsely|thinly|freshly|мелко|крупно|тонко) )*(?:geschnitten|gehackt|gewürfelt|gerieben|geraspelt|gehobelt|gepresst|zerdrückt|gemahlen|getrocknet|geräuchert|geschält|entkernt|entsteint|abgetropft|halbiert|geviertelt|geschmolzen|zerlassen|püriert|aufgetaut|verquirlt'
  + '|chopped|minced|diced|sliced|grated|crushed|peeled|melted|softened|halved|quartered|cubed|shredded|drained|rinsed|beaten|divided|(?:нарезанн|измельч[её]нн|т[её]рт|нат[её]рт|очищенн|молот)\\p{L}+)';
const PREPARED = when(/ (?:in|ge|zer|ent|ab|halb|pü|auf|ver|[a-z]+ed$|[a-z]+en$|нарез|измельч|т[её]рт|нат[её]рт|очищ|молот)/iu, `^(.*?\\p{L}{3,}.*?) ((?:in (?:\\p{L}+e[nr]? ){0,3}(?:streifen|würfeln?|stücken?|scheiben|ringen?|spalten|röschen|stiften?)(?: ${HOW_DONE})?|${HOW_DONE}(?:(?: ?,| und| and| &| и) ${HOW_DONE})*(?: (?:кубик|солом|кольц|полукольц|круж|ломт)\\p{L}+)?))$`);
function setApart(name, note) {
  // „Butter zum Einfetten“, „Mehl zzgl. etwas mehr für die Arbeitsfläche“
  const [, whatFor, aim] = name.match(/^(\p{L}[^():]{1,40}?),? ((?:(?:zzgl\.?|zuzüglich|plus|und|and|\+|mit) (?:etwas |a little |some )?(?:mehr|extra|more) )?(?:zum|zur|fürs|für (?:die|das|den|eine[nr]?|ein)|for(?: the| an?)?|для) \p{L}+(?: (?:(?:und|oder|and|or|и|&) )?\p{L}+)?)$/iu) || [];
  if (whatFor && !/(?:^| )(?:und|and|oder|or|и|или|та|або|gewürz\p{L}*|mischung|mix|soße|sauce|seasoning|приправа|специи|смесь|соус)$/iu.test(whatFor)) return [whatFor, [note.replace(/^(?:Etwas|Bisschen|Ein|Optional|Some|A)(?!\p{L})/u, (w) => w.toLowerCase()), aim.charAt(0).toLowerCase() + aim.slice(1)].filter(Boolean).join(', ')];
  const [, food, how] = PREPARED(name) || [];
  if (!food) return [name, note];
  const [, thing, aside] = food.match(/^([^()]*\p{L}[^()]*?),? \(([^()]+)\)$/u) || [];
  return [thing || food, [aside, how.charAt(0).toLowerCase() + how.slice(1), note].filter(Boolean).join(', ')];
}
// „Vanilleextrakt *“: Das Sternchen weist nur auf Werbung oder eine Fußnote hin
export const noStar = (s) => s.replace(/(^|[\p{L}\p{N})%]) ?\*+(?=$|[,;)]|\s(?!\s*\d))/gu, '$1').trim();
function ingredientOf(line, lang) {
  const item = read(line);
  const { amount, amountMax, about, unit, id } = item;
  const [name, note] = setApart(item.name, item.note);
  const text = noStar(plural(name, amountMax || amount));
  const clean = calmName(text); // „450 g MEHL“
  const swap = (i) => fromCups(i, item, line.text, lang) || metric(i, lang);
  return swap({ line: line.n, amount, amountMax, about, unit: unitLabel(id, lang) || unit, name: clean.length > 1 ? capital(clean) : bare(line.text), note: noStar(plural(/\p{Lu}{4}/u.test(note) && note === note.toUpperCase() ? note.toLowerCase() : note, amount)).replace(/, \(/g, ' ('), group: line.group });
}
const TO_SERVE = rx(/^(?:zum (?:servieren|anrichten)|(?:for|to) (?:serve|serving)|serving|(?:для )?подач[аи]|для сервировки|servis(?: için)?|per servire|pour servir|para servir)$/iu);
// „Salz, Pfeffer, Paprika“ in einer Zeile ohne Mengen sind drei Zutaten, „Butter, weich“ ist eine
const EXTRAS = rx(/^(?:(?:for|für (?:die|das|den)|zum|zur|als|as|для) )?(?:toppings?|garnish(?:es|ing)?|garnitur|garnierung|garnieren|servieren|bestreuen|dekorieren|serving|deko(?:ration)?|подачи|украшения)(?!\p{L})/iu); // „Garnishes: cilantro, peanuts“ ist auch mitten in der Sauce eine eigene Gruppe
function ingredientsOf(line, lang) {
  const one = ingredientOf(line, lang);
  // „Soße: Mayo, Ketchup und Senf“
  const [, head, rest] = (!one.amount && (!line.group || EXTRAS.test(bare(line.text))) && bare(line.text).match(/^([^:\d]{3,30}): ?(\p{L}[^\d:]+)$/u)) || [];
  if (head && (COMPONENT.test(head) || PART.test(head) || EXTRAS.test(head))) {
    const names = rest.replace(/,? (?:etc|usw)\.?$/iu, '').split(/ ?[,;+] ?(?:(?:und|and|sowie|и) )?| (?:und|and|и|&) /iu).map((x) => x.replace(/[.\s]+$/, '')).filter(Boolean);
    if (names.every((x) => words(x) >= 1 && words(x) <= 4)) return names.map((x) => ({ ...one, name: capital(x), note: '', group: capital(head) }));
  }
  const all = bare(line.text).replace(/^(\p{Lu}[\p{L}-]+),? \((\p{Lu}[\p{L}-]+(?:(?:, | und | & )\p{Lu}[\p{L}-]+)*)\)$/u, (x, first, more) => (/^(?:gewürze?|kräuter|spices?|seasonings?|herbs?|специи|приправ\p{L})$/iu.test(first) ? more : PANTRY.test(first) && PANTRY.test(more) ? `${first}, ${more}` : x));
  const text = all.replace(/^(?:(?:gewürze?|kräuter|spices?|seasonings?|außerdem|dazu|специи)\s*:|(?:\p{L}+ )?würzen mit:?)\s*/iu, '') // „Gewürze: Salz, Pfeffer und was du magst“
    .replace(/,? (?:und|oder|and|or) (?:was|alles|andere|weitere|whatever|anything|any|other)(?!\p{L}).*$/iu, '')
    .replace(/^([^,():\d]*\p{L}{4}) (salz|salt|соль)(?= ?(?:,|&|und |and |и ) ?(?:pfeffer|pepper|перец)\P{L}*$)/iu, (x, first, salt) => (PANTRY.test(first) && !/(?:prise|etwas|wenig|bisschen)$/iu.test(first) ? `${first}, ${salt}` : x)); // „Frische Petersilie Salz, Pfeffer“
  const [, some, core, aim] = (!one.amount && text.match(/^((?:[Ee]twas|[Ee]in wenig|(?:[Ee]in )?[Bb]isschen|[Ss]ome|[Нн]емного) )?(\p{L}[^():\d]+?)( (?:zum|zur|fürs|für|for|для) \p{L}[^,;():\d]*)?$/u)) || [];
  // „Salz / Pfeffer (sonstige Gewürze deiner Wahl)“
  const [, shaker, others] = (!one.amount && text.replace(/^([^()]+\/[^()]+?)(?:,? | ?[–—-] ?)((?:je )?nach (?:geschmack|belieben|bedarf)|to taste|по вкусу|за смаком|до смаку)\.?$/iu, '$1 ($2)').match(/^([^():\d]+?)(?: ?\(([^()]{3,60})\))?$/u)) || [];
  if (shaker && (others || shaker.includes('/')) && SEASONS.test(shaker) && !/ (?:und|and|и|&) /iu.test(shaker)) {
    const jars = shaker.split(/ ?[,/] ?/).map(capital);
    if (jars.length > 1) return jars.map((name, i) => ({ ...one, name, note: i === jars.length - 1 ? others || '' : '' }));
  }
  const wide = (some || aim) && core.includes(',') ? core : '';
  const [, stock, taste] = (!one.amount && !some && !aim && !/[():\d]/.test(text) && text.match(/^(.+?)(?:(?:,? | ?[–—-] ?)((?:je )?nach (?:geschmack|belieben|bedarf)|to taste|по вкусу|за смаком|до смаку))?[.,;]?$/iu)) || [];
  const shelf = stock?.includes(',') ? stock.split(/ ?, ?(?:(?:und|and|и|та) )?| (?:und|and|и|та|&) /iu).map((x) => x.replace(/^[\s–—-]+|[\s–—-]+$/g, '')) : [];
  if (shelf.length > 1 && shelf.every((x) => words(x) >= 1 && words(x) <= 3 && (PANTRY.test(x) || (EXTRA.test(x) && words(x) === 1)))) return shelf.map((x) => ({ ...one, name: capital(x), note: taste ? taste.charAt(0).toLowerCase() + taste.slice(1) : '' }));
  const milled = text.match(/^(\p{L}+) (aus der mühle)(?:, ?| und | & )(\p{L}+(?:(?:, ?| und | & )\p{L}+)*)$/iu); // „Pfeffer aus der Mühle, Salz“
  if (milled && !one.amount && PANTRY.test(milled[1]) && milled[3].split(/, ?| und | & /).every((x) => PANTRY.test(x))) return [{ ...one, name: capital(milled[1]), note: milled[2] }, ...milled[3].split(/, ?| und | & /).map((x) => ({ ...one, name: capital(x), note: '' }))];
  const mill = text.match(/^(\p{L}+(?:, \p{L}+)*),? (?:und |& )?(\p{L}+) (aus der mühle)$/iu); // „Salz, Pfeffer aus der Mühle“
  if (mill && !one.amount && PANTRY.test(mill[1])) return [...mill[1].split(/, /).map((x) => ({ ...one, name: capital(x), note: '' })), { ...one, name: capital(mill[2]), note: mill[3] }];
  const outer = (x) => x.replace(/ ?\([^()]*\)/g, '');
  const noted = one.amount || /[:\d]/.test(text) || !text.includes('(') ? [] : text.split(/ ?[,;](?![^()]*\)) ?(?:(?:und|and|sowie|и) )?/iu).map((x) => x.trim()).filter(Boolean);
  if (noted.length > 3 && noted.every((x) => words(outer(x)) >= 1 && words(outer(x)) <= 3) && noted.filter((x) => PANTRY.test(outer(x))).length >= noted.length * 0.6) return noted.map((x) => ingredientOf({ ...line, text: x }, lang));
  const parts = one.amount || (one.note && text === bare(line.text) && !wide) || /[():\d]/.test(text) ? [] : (wide || text).split(/ ?[,;] ?(?:(?:und|and|sowie|и) )?/iu).map((x) => x.replace(/[.\s]+$/, '')).filter(Boolean);
  if (parts.length > 1 && / (?:und|and|и|&) /iu.test(parts[parts.length - 1])) parts.push(...parts.pop().split(/ (?:und|and|и|&) /iu));
  const known = parts.filter((x) => PANTRY.test(x)).length;
  if (parts.length < 2 || parts.some((x) => words(x) > 3 || !/\p{L}{2}/u.test(x))) return [one];
  if (!(parts.length >= 4 && known >= parts.length * 0.6) && !(known && parts.length < 5 && EXTRAS.test((aim || '').trim())) && !parts.slice(1).every((x) => PANTRY.test(x) || (/^\p{Lu}/u.test(x) && /^\p{Lu}/u.test(parts[0])))) return [one];
  return parts.map((x, i) => ({ ...one, name: capital(x), note: wide ? [!i && some, aim].filter(Boolean).map((y) => (y === y.toUpperCase() ? y.toLowerCase() : y).trim().replace(/^\p{Lu}/u, (c) => c.toLowerCase()).replace(/[.\s]+$/, '').replace(/ (\p{Ll})(?=\p{Ll}+en$)/u, (all, c) => (/^ ?zu[mr] /i.test(aim || '') ? ` ${c.toUpperCase()}` : all))).join(', ') : '' }));
}
// „0,75 pound“ und „16 ounces“ in Gramm, wenn eine Zeile nicht übersetzt werden konnte
const METRIC = { oz: ['g', 28.35], lb: ['g', 453.6], floz: ['ml', 29.57], pint: ['ml', 473], quart: ['ml', 946], gallon: ['ml', 3785] };
// „½ Saft Zitrone“ und „½ Stück Zitronensaft“ meinen den Saft einer halben Zitrone
const FRUIT = { zitrone: 'Zitrone', limette: 'Limette', orange: 'Orange' };
function squeezed(i) {
  const of = (part) => ({ ...i, note: [part, ...i.note.split(', ').filter((x) => x && !new RegExp(part, 'iu').test(x))].join(', ') });
  if (/^(?:saft|abrieb|schale)$/iu.test(i.unit)) return { ...of(capital(i.unit)), unit: '' };
  const [, fruit, part] = (i.amount && /^(?:stück|stk\.?|)$/iu.test(i.unit) && i.name.match(/^(?:frische[rsn]? )?(zitrone|limette|orange)n(saft|abrieb|schale)$/iu)) || [];
  return fruit ? { ...of(capital(part)), unit: '', name: `${FRUIT[fruit.toLowerCase()]}${(i.amountMax || i.amount) > 1 ? 'n' : ''}` } : i;
}
// Eine amerikanische Tasse fasst 240 ml. Flüssiges steht danach in Millilitern da, für das Übrige gilt, was eine Tasse davon wiegt
const US_CUP = rx(/(?:^|[^\p{L}])cups?(?!\p{L})/iu);
const PER_CUP = [
  ['g', 120, 'puderzucker|(?:powdered|icing|confectioners?’?s?\'?) sugar'], ['g', 200, '\\p{L}*zucker|sugar'],
  ['g', 100, 'mandelmehl|gemahlene mandeln|almond flour|almond meal|ground almonds|pasta|\\p{L}*nudeln|penne|fusilli|ma[ck]+aroni|noodles'], ['g', 125, '\\p{L}*mehl|flour|\\p{L}*stärke|(?:corn|potato )?starch'],
  ['g', 90, 'kakao(?:pulver)?|backkakao|cocoa(?: powder)?|\\p{L}*flocken|oats?|oatmeal'], ['g', 60, 'panko\\p{L}*'], ['g', 110, 'semmelbrösel|paniermehl|bread ?crumbs'],
  ['g', 250, 'erdnussbutter|erdnussmus|mandelmus|nussmus|tahini?|(?:peanut|almond) butter'], ['ml', 240, 'buttermilch|buttermilk'], ['g', 225, '\\p{L}*butter|margarine'],
  ['g', 330, '\\p{L}*honig|\\p{L}*sirup|honey|\\p{L}*syrup|molasses|melasse'],
  ['g', 240, '\\p{L}*joghurt|yogh?urt|schmand|saure sahne|sauerrahm|sour cream|crème fraîche|mayonn?aise|mayo|quark|ricotta|hüttenkäse|cottage cheese|frischkäse|cream cheese|mascarpone'],
  ['ml', 240, '\\p{L}*wasser|water|\\p{L}*milch|milk|\\p{L}*sahne|half and half|cream|\\p{L}*brühe|\\p{L}*fond|broth|stock|\\p{L}*saft|juice|\\p{L}*wein|wine|\\p{L}*öl|oil|\\p{L}*essig|vinegar|bier|beer|kaffee|coffee|espresso|\\p{L}*soße|\\p{L}*sauce|passata|tomatenpüree|passierte tomaten'],
  ['g', 190, '\\p{L}*reis|rice|quinoa|couscous'], ['g', 110, '\\p{L}*käse|cheese|parmesan|cheddar|mozzarella|gouda|gruyère|emmentaler|pecorino'],
  ['g', 170, 'schoko\\p{L}*|chocolate chips'], ['g', 85, 'kokos(?:raspeln?|flocken)|(?:shredded|desiccated) coconut'], ['g', 130, '\\p{L}*nüsse|\\p{L}*nuss\\p{L}*|walnuts|pecans|mandeln|almonds|cashews?|karotten?|möhren?|carrots?'],
  ['g', 150, '\\p{L}*zwiebeln?|onions?|(?:rote |grüne |gelbe )?paprika(?:schoten?)?|bell peppers?|\\p{L}*beeren?|\\p{L}*berries'], ['g', 170, 'erbsen|peas|mais|corn|\\p{L}*bohnen|beans|kichererbsen|chickpeas|linsen|lentils'],
  ['g', 30, '\\p{L}*spinat|spinach|rucola|arugula|grünkohl|kale'],
].map(([id, per, names]) => [id, per, rx(`(?:^|[^\\p{L}])(?:${names})(?!\\p{L})`, 'iu')]);
const evenly = (x) => {
  const to = (step) => Math.round(x / step) * step;
  const by = (step) => Math.abs(x - to(step));
  return x >= 1500 ? to(50) : x >= 500 ? (by(10) < 0.5 ? to(10) : to(25)) : x >= 100 ? (by(25) < 2.6 ? to(25) : to(10)) : x >= 20 ? to(5) : Math.round(x);
};
function fromCups(i, x, text, lang) {
  if (lang !== 'de' || x?.id !== 'cup' || !x.amount || !US_CUP.test(text)) return null;
  const [id, per] = PER_CUP.find(([, , re]) => re.test(i.name)) || [];
  const mine = unitOf(i.unit).id;
  const ratio = i.amount / (x.amount * per);
  if (!id || (/^(?:g|ml)$/.test(mine) && (mine === id || /^(?:g|ml)$/.test(id) && per === 240) && ratio > 0.7 && ratio < 1.4)) return null; // so umgerechnet stimmt es schon
  if (!/^(?:cup|g|ml|)$/.test(mine)) return null;
  const told = measuresIn(text).find((y) => /^(?:g|ml)$/.test(y.id) && y.amount > x.amount * per * 0.5 && y.amount < x.amount * per * 2); // „5 cups short pasta (340-390 grams)“
  if (told) return { ...i, amount: told.amount, amountMax: told.amountMax || 0, about: !!told.about, unit: unitLabel(told.id, lang), note: noOunces(i.note) };
  return { ...i, amount: evenly(x.amount * per), amountMax: x.amountMax ? evenly(x.amountMax * per) : 0, about: true, unit: unitLabel(id, lang), note: noOunces(i.note) };
}
// „(aus 32 oz)“, „entspricht 0,5 Tassen“: Umgerechnet braucht die alte Angabe niemand mehr
const OLD_SIZE = rx(/^(?:(?:entspricht|entsprechen|aus|ca\.?|etwa|ungefähr|das sind|original:?|gleich|=|≈|~|equals?|из|около) ?)*(?:\d[\d.,/ ½¼¾⅓⅔⅛–-]*|[½¼¾⅓⅔⅛]) ?(?:oz|unzen?|ounces?|lbs?|pounds?|cups?|(?:us-)?tassen?|sticks?|fl\.? ?oz)\.?$/iu);
function noOunces(note) {
  const parts = String(note || '').split(/, (?!\d)|; /);
  const rest = parts.filter((x) => !OLD_SIZE.test(x.trim()));
  return rest.length < parts.length ? rest.join(', ') : note;
}
function metric(i, lang) {
  const [id, factor] = METRIC[unitOf(i.unit).id] || [];
  if (!id || lang === 'en') return i;
  return { ...i, amount: evenly(i.amount * factor), amountMax: i.amountMax ? evenly(i.amountMax * factor) : 0, about: true, unit: unitLabel(id, lang), ...(i.note ? { note: noOunces(i.note) } : {}) };
}
const stepOf = (list) => ({ lines: list.map((l) => l.n), text: capital(list.map((l) => bare(LAYER.test(l.text) ? l.text : bare(l.text).replace(/^(?:\d{1,2}(?:[.)]|:(?!\d))|(?:schritt|step|шаг) ?\d{1,2}(?: ?[:.)–-]|(?= \p{Lu})))\s*/iu, ''))).reduce((all, x) => `${all}${/[\p{L}\d)]$/u.test(all) ? (isBit(x) || (/^\p{Ll}|^\d/u.test(x) && /^\P{L}*\d/u.test(x)) ? ',' : /^\p{Lu}/u.test(x) ? '.' : '') : ''} ${x}`).replace(/(\p{Ll}{3}[.!?])(?=\p{Lu}\p{Ll}+[ ,])/gu, '$1 ').replace(/^\(\s*([^()]{8,}?)\s*\)[.!]?$/, '$1').replace(/^\p{Lu}{5,}(?=: )/u, (w) => w.charAt(0) + w.slice(1).toLowerCase())), minutes: 0 }); // „… Standfestigkeit hat.Nach der Gehzeit …“
// „Backofen vorheizen“ / „180 Grad, Umluft“ / „45 Minuten“: Bruchstücke eines Schritts
const isBit = (s) => /^\P{L}*\d/u.test(s) && words(s) <= 6 && TIMED.test(s) && !isAction(s) && !NUMBERED.test(s) && !/[.!?] /.test(s);

// Zeiten und Temperaturen im Text: { a, b (bei „15–20“), kind: 'time' | 'temp', at, size, unit }. Zeiten in Minuten.
const FACT = rx(/(\d+(?:[.,]\d+)?)(?: ?(?:-|–|—|bis(?: zu)?|to|до) ?(\d+(?:[.,]\d+)?))? ?(°? ?[CF](?!\p{L})|°|grad(?: celsius)?(?!\p{L})|градус\p{L}*|derece(?!\p{L})|gradi(?!\p{L})|stunden?|std\.?|godzin(?:a|y|ę)?|godz\.?|h(?!\p{L})|hours?|hrs?|час(?:а|ов)?|годин[аиу]?|saat(?!\p{L})|or[ae](?!\p{L})|heures?|horas?|minuten?|min\.?|minutes?|mins?|dakika|dk|minut(?:[io]s?|y|a|ę)?|минут[аы]?|мин\.?|хвилин[аиу]?|хв\.?|sekunden?|sek\.?|saniye|sn(?!\p{L})|seconds?|secs?|секунд\p{L}*|сек\.?)/giu);
function factsIn(text) {
  return [...String(text || '').matchAll(FACT)].map((m) => {
    const u = m[3].toLowerCase();
    const hour = /^(?:st|h|час|годин|godz|saat|or[ae])/.test(u);
    const brief = /^(?:se[ck]|sn|saniye|сек)/.test(u);
    const temp = !hour && !brief && !/^(?:min|мин|хв|dakika|dk)/.test(u);
    const value = (x) => (x ? toNumber(x) * (hour ? 60 : brief ? 1 / 60 : 1) : 0);
    return { a: value(m[1]), b: value(m[2]), kind: temp ? 'temp' : 'time', brief, fahrenheit: /f$/.test(u.trim()), at: m.index, size: m[0].length, unit: m[3] };
  }).filter((f) => f.kind === 'time' || f.a >= 40);
}
const celsius = (f) => (f.fahrenheit ? ((f.a - 32) * 5) / 9 : f.a);
// Meinen beide dieselbe Zeit oder Temperatur? „350 °F“ und „175 °C“ gelten als gleich
const alike = (x, f) => x.kind === f.kind && (f.kind === 'temp' ? Math.abs(celsius(x) - celsius(f)) <= 10 : near(x.a, f.a) || (f.b > 0 && x.a >= f.a && x.a <= f.b));

const TIME_WORDS = { de: ['Min.', 'Std.', 'Sek.'], en: ['min', 'h', 'sec'], ru: ['мин', 'ч', 'сек'], pl: ['min', 'godz.', 'sek.'], tr: ['dk', 'saat', 'sn'] };
const comma = (n, lang) => { const x = String(Math.round(n * 100) / 100); return lang === 'en' ? x : x.replace('.', ','); };
function showFact(f, lang) {
  const span = (g, unit) => `${comma(g(f.a), lang)}${f.b ? `–${comma(g(f.b), lang)}` : ''} ${unit}`;
  if (f.kind === 'temp') return span(f.fahrenheit ? (x) => Math.round((x - 32) / 9) * 5 : (x) => x, '°C');
  const [min, hour, sec] = TIME_WORDS[lang] || TIME_WORDS.de;
  if (f.brief) return span((x) => Math.round(x * 60), sec);
  return f.a >= 90 ? span((x) => x / 60, hour) : span((x) => x, min);
}

// Zeiten eines Schritts prüfen: „15–20 Min.“ darf nicht zu 15 oder 17 werden, und keine Zeit aus der Vorlage darf fehlen
// Fotos und Videos: Der Timer richtet sich nach der Zeit, die im Schritt steht. Zweimal derselbe Schritt ist einer
export function checkTimers(steps, lang) {
  return steps.filter((s, k) => !steps.some((x, y) => y < k && letters(x.text) === letters(s.text))).map(({ text, minutes }) => {
    const step = { text, minutes, lines: [] };
    if (factsIn(text).some((f) => f.kind === 'time')) checkTimes([step], [], lang, true);
    return { text: step.text, minutes: step.minutes };
  });
}
function checkTimes(steps, lines, lang, sameLang) {
  const facts = new Map(lines.map((l) => [l.n, factsIn(l.text)]));
  const anywhere = [...facts.values()].flat().filter((f) => f.kind === 'time');
  steps.forEach((s) => {
    const wanted = s.lines.flatMap((n) => facts.get(n) || []);
    wanted.filter((f) => f.b).forEach((f) => {
      const inText = factsIn(s.text).filter((x) => x.kind === f.kind);
      if (inText.some((x) => x.b && near(x.b, f.b))) return;
      const wrong = inText.find((x) => !x.b && (near(x.a, f.a) || near(x.a, f.b) || (x.a > f.a && x.a < f.b)));
      if (!wrong || wanted.some((x) => x !== f && !x.b && near(x.a, wrong.a))) return;
      const hour = /^(?:st|h|час|godz|saat)/i.test(wrong.unit) ? 60 : wrong.brief ? 1 / 60 : 1;
      const right = f.kind === 'time' && hour === 1 && f.a >= 90 ? showFact(f, lang) : `${comma(f.a / hour, lang)}–${comma(f.b / hour, lang)} ${wrong.unit.trim()}`;
      s.text = s.text.slice(0, wrong.at) + right + s.text.slice(wrong.at + wrong.size);
    });
    // Der Timer braucht eine Zeit, die es in der Vorlage oder im Schritt gibt, bei „15–20 Min.“ die längere
    const known = [...(s.lines.length ? wanted : anywhere), ...factsIn(s.text)].filter((f) => f.kind === 'time');
    if (s.minutes && !known.some((f) => near(s.minutes, f.a) || near(s.minutes, f.b)) && !/nacht|overnight|ноч/i.test(s.text)) {
      const own = factsIn(s.text).filter((f) => f.kind === 'time');
      s.minutes = Math.round(known.find((f) => f.b && s.minutes > f.a && s.minutes < f.b)?.b || (own.length === 1 ? own[0].b || own[0].a : 0));
    }
  });
  // Fehlt eine Zeit oder Temperatur ganz, kommt sie in Klammern an den Schritt, der aus dieser Zeile stammt
  const told = new Map(steps.map((s) => [s, factsIn(s.text)]));
  const lost = new Map();
  lines.filter((l) => l.kind === 'step').forEach((l) => {
    const from = steps.filter((s) => s.lines.includes(l.n));
    if (!from.length) return;
    const there = sameLang ? from.flatMap((s) => told.get(s)) : [...told.values()].flat(); // Übersetzt kann sie auch beim Nachbarschritt stehen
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

const ONLY_ABOUT = rx(`^${ABOUT}$`, 'iu'); // Zusatz „ca.“
const PANTRY = rx(/(?:^|[^\p{L}])(?:muskat\p{L}*|zimt|kümmel|kreuzkümmel|majoran|oregano|thymian|rosmarin|basilikum|dill|kurkuma|ingwer|koriander|curry(?:pulver)?|lorbeer\p{L}*|nelken?|essig|senf|honig|cumin|nutmeg|cinnamon|thyme|basil|ginger|vinegar|mustard|honey|корица|укроп|петрушка|чеснок|\p{L}*salz|\p{L}*pfeffer|\p{L}*öl|butter|margarine|wasser|zucker|mehl|\p{L}*petersilie|schnittlauch|\p{L}*gewürze?|knoblauch\p{L}*|zwiebeln?|paprika\p{L}*|chili\p{L}*|zitronensaft|salt|pepper|\p{L}*oil|water|sugar|flour|parsley|garlic|соль|сол[иь]|перец|перца|масло|масла|вода|воды|сахар\p{L}*|мук[аи]|зелень|зелени|сіль|солі|перець|перцю|олі[яїю]|цибул[яіию]|часник\p{L}*|цук(?:ор|ру)|борошн[оа]|вод[иу]|лавров\p{L}+(?: лист)?|хмели-сунели|\p{L}*brühe|\p{L}*brühwürfel)(?!\p{L})/iu);

// Vergleicht die Antwort der KI mit der Vorlage. language: Sprache der Vorlage. Ist sie die der App (sameLang), lassen sich auch
// Wörter vergleichen und fehlende Zeilen wörtlich ergänzen (fill). Sonst stehen fehlende Zeilen in „missing“ zum Nachfragen.
// open: Zur Vorlage gehört ein Video, dann dürfen Zutaten (line 0) und Schritte auch von dort kommen.
export function checkRecipe(data, src, { lang = 'de', language = lang, sameLang = language === lang, open = false, fill = sameLang } = {}) {
  const { lines } = src;
  const list = (x) => (Array.isArray(x) ? x : []);
  const num = (v) => (Number(v) > 0 ? Number(v) : 0);
  const str = (v) => String(v ?? '').trim().replace(/^\d{1,3}\| ?/, ''); // manchmal schreibt die KI die Zeilennummer mit ab

  // Zutaten: Zeile zuordnen, Mengen abgleichen, Erfundenes und Doppeltes weglassen
  const told = list(data?.ingredients).map((i) => ({ line: num(i?.line), amount: num(i?.amount), amountMax: num(i?.amountMax), about: !!i?.about, unit: str(i?.unit), name: str(i?.name), note: str(i?.note), group: rightArticle(str(i?.group)) }))
    .filter((i) => i.name)
    .map((i) => (lang === 'de' ? { ...i, unit: i.unit.replace(/^(?:stk|stck|st)\.?$/iu, 'Stück'), name: /^\p{L}+$/u.test(i.name) ? capital(i.name) : i.name } : i)) // „2 stk“, „300 ml schlagsahne“
    .map((i) => (/[/(]\p{L}{1,2}(?:\)|$)/u.test(i.name) ? { ...i, name: plural(i.name, i.amountMax || i.amount) } : i)) // „4 Gewürzgurke/n“
    .map((i) => { const x = i.amount || i.unit ? null : parseIngredient(i.name); return x?.amount && x.unit && x.name ? { ...i, amount: x.amount, amountMax: x.amountMax, about: x.about, unit: unitLabel(x.id, lang) || x.unit, name: x.name } : i; }) // „Prise Zucker“
    .map((i) => (!i.amount && ALONE_UNIT.test(i.unit) ? { ...i, amount: 1 } : i))
    .map((i) => (!i.amount && i.unit && /^(?:einige|ein paar|wenige|mehrere|a few|some|several|несколько)$/iu.test(i.note) ? { ...i, unit: `${i.note.toLowerCase()} ${i.unit}`, note: '' } : i)) // „einige EL Zucker“
    .map((i) => (i.unit && letters(plural(i.unit, 1)) === letters(plural(i.name, 1)) ? { ...i, unit: '' } : /\(\p{L}{1,2}\)$/u.test(i.unit) ? { ...i, unit: plural(i.unit, i.amountMax || i.amount) } : i)) // „1 Ei(er) Ei“, „1 Lorbeerblatt Lorbeerblatt“
    .flatMap((i) => { const parts = i.amount || i.unit ? [] : i.name.split(/, (?:und |and |и )?| (?:und|and|и|&) /u); return parts.length > 1 && parts.every((x) => PANTRY.test(x) && words(x) < 4) ? parts.map((name) => ({ ...i, name: lang === 'de' ? name : capital(name) })) : [i]; }) // „Salz, schwarzer Pfeffer“
    .map((i) => { const [, name, how] = i.name.match(/^(\p{L}[^,():\d]{1,40}), (\p{Ll}[^,():\d]{2,40})$/u) || []; return how && !/\p{Lu}/u.test(how) && !PANTRY.test(how) && !/^(?:und|oder|and|or|и|или) /u.test(how) ? { ...i, name, note: [how, i.note].filter(Boolean).join(', ') } : i; }) // „Tomaten, geschälte“
    .map((i) => (ONLY_ABOUT.test(i.note) ? { ...i, note: '', about: true } : i))
    .map(squeezed);
  // Zählt die KI um eine Zeile daneben, stimmen fast alle Mengen in der Nachbarzeile
  const hits = (d) => told.filter((i) => i.amount && i.line && lines[i.line - 1 + d] && fitOf(i, lines[i.line - 1 + d]) === 2).length;
  const shift = [-1, 1].find((d) => hits(d) >= 3 && hits(d) >= hits(0) * 2) || 0;
  told.forEach((i) => { if (i.line) i.line += shift; });
  const split = splitUp(told, lines, sameLang);
  const tongueOf = tongues(lines);
  const strange = (l) => sameLang && !!tongueOf.get(l) && tongueOf.get(l) !== lang; // dasselbe Rezept noch einmal in einer anderen Sprache
  let certain = () => true;
  let ingredients;
  let blind = false; // Andere Sprache, und kaum eine Menge lässt sich wiederfinden: Dann gilt die Antwort der KI, wie sie ist
  if (sameLang) {
    const cited = told.filter((i) => { const l = lines[i.line - 1]; return content(l) && ((i.amount && fitOf(i, l)) || named(i, l) > 0); }).length;
    const used = new Map(); // Zeile → Zutaten, die schon daraus stammen
    ingredients = told.map((i) => {
      const line = split.get(i) || lineOf(i, lines, cited >= told.length * 0.6, used);
      if (line) used.set(line, [...(used.get(line) || []), i]);
      return { i, line };
    });
    // Was nur im Video vorkommt, gehört zu keiner Zeile
    if (open) ingredients = ingredients.map((x) => (x.i.line || (x.line && named(x.i, x.line) >= 0.5 && (!x.i.amount || fitOf(x.i, x.line))) ? x : { i: x.i, line: null }));
    // „1 EL Öl“ ist nicht auch noch „1 EL Zucker“
    ingredients = ingredients.filter((x, _, all) => !x.line || !onlyOne(x.line) || named(x.i, x.line) > 0 || !all.some((y) => y.line === x.line && named(y.i, y.line) > 0));
  } else {
    const rows = align(told, lines);
    ingredients = told.map((i, k) => ({ i, line: split.get(i) || rows[k] }));
    // Stimmen die genannten Zeilen bei den Zutaten mit Menge, gelten sie auch dort, wo die Menge abweicht
    const checks = told.filter((i) => i.amount && lines[i.line - 1]?.item?.amount);
    const honest = checks.length >= 3 && checks.filter((i) => fitOf(i, lines[i.line - 1]) === 2).length >= checks.length * 0.7;
    certain = (x) => (honest && x.i.line === x.line.n) || overlap(x.i.name, x.line.text) > 0 || (told.indexOf(x.i) > 0 && rows[told.indexOf(x.i) - 1]?.n === x.line.n - 1 && rows[told.indexOf(x.i) + 1]?.n === x.line.n + 1);
    const counted = ingredients.filter((x) => x.i.amount);
    const found = counted.length >= 3 ? counted.filter((x) => x.line && fitOf(x.i, x.line) === 2).length / counted.length : ingredients.filter((x) => x.line).length / (told.length || 1);
    blind = !open && found < 0.5;
  }
  if (!open && sameLang) ingredients = ingredients.filter((x) => x.line);
  ingredients = ingredients.filter((x) => !(x.line?.kind === 'text' && tinOf(x.line.text)) // Die Backform ist keine Zutat
    && !(x.line?.kind === 'step' && !x.i.unit && words(x.i.name) >= 3 && isAction(x.i.name)) && !(x.line?.kind === 'head' && !x.i.amount && (/:$/.test(x.i.name) || headingOf(x.i.name)?.sec))); // „Preheat oven to 375 F.“ und „Zutaten für 40 Stück:“ auch nicht
  const group = new Map(); // Name der KI für jede Gruppe der Vorlage
  const parts = stretches(lines);
  ingredients.forEach(({ i, line }) => {
    if (!line?.group || !i.group) return;
    const name = TO_SERVE.test(line.group) && !sameLang ? { en: 'To serve', ru: 'Для подачи', pl: 'Do podania', tr: 'Servis için' }[lang] || 'Zum Servieren' : i.group;
    [parts[line.n - 1], line.group].forEach((key) => { if (!group.has(key)) group.set(key, name); });
  });
  if (blind) ingredients = told;
  else {
    const fromList = (x) => ingredients.filter((y) => y !== x && y.line?.kind === 'ingr');
    ingredients = ingredients.filter((x, k) => !(x.line && ingredients.some((y, j) => j < k && y.line === x.line && letters(y.i.name) === letters(x.i.name) && y.i.group === x.i.group && (onlyOne(x.line) || y.i.amount === x.i.amount)))
      // „Zwiebeln“ aus einem Schritt, die schon in der Zutatenliste stehen
      && !(x.line?.kind === 'step' && (x.i.amount ? fromList(x).some((y) => related(y.i.name, x.i.name) && y.i.amount === x.i.amount) : sameLang && overlap(x.i.name, fromList(x).map((y) => y.i.name).join(' ')) > 0.7)));
    ingredients = ingredients.map((x, _, all) => (x.line ? { ...checkAmount(x.i, x.line, all.filter((y) => y.line === x.line).map((y) => y.i), lines, lang, sameLang, certain(x)), line: x.line.n } : x.i));
    // „210 g Butter oder Margarine“: nicht beides, die zweite gehört in den Zusatz der ersten
    ingredients = ingredients.filter((i, k) => {
      const l = lines[i.line - 1];
      const first = i.amount && l ? ingredients.slice(0, k).find((x) => x.line === i.line && x.amount === i.amount && x.unit === i.unit) : null;
      const [, choice] = (first && onlyOne(l) && !/(?:^|[^\p{L}])(?:und|and|и|та|sowie|plus)(?!\p{L})|[&+]/iu.test(l.text) && l.text.match(/(?:^|[^\p{L}])((?:oder|or|или|або) \p{L}[^,;()]{1,40})/iu)) || [];
      if (!choice) return true;
      const other = sameLang ? choice.trim() : `${{ en: 'or', ru: 'или', pl: 'lub', tr: 'veya' }[lang] || 'oder'} ${i.name}`;
      if (!(overlap(other, `${first.name} ${first.note}`) > 0.6)) first.note = [first.note, other].filter(Boolean).join(', ');
      return false;
    });
    ingredients.forEach((i) => { if (i.note && (/mittelwert|durchschnitt|average|среднее|(?:geschätzt|gemittelt|estimated) (?:aus|from) /iu.test(i.note) || repeats(i))) i.note = ''; });
    // Übersetzt und ohne Zeile: Die Zutat bleibt stehen, ihre Menge nur, wenn es sie in der Vorlage gibt
    if (!open && !sameLang) ingredients = ingredients.map((i) => (lines[i.line - 1]?.kind || !i.amount || lines.some((l) => content(l) && fitOf(i, l) === 2) ? i : { ...i, amount: 0, amountMax: 0, unit: '' }));
  }

  // Schritte: Jeder braucht eine Zeile der Vorlage, die wirklich eine Anweisung ist
  const sourceSteps = lines.filter((l) => l.kind === 'step');
  const evidence = (l) => content(l) && (/^(?:step|tip)$/.test(l.kind) || isAction(l.text) || TIMED.test(l.text));
  const given = list(data?.steps).map((s) => ({ lines: list(s?.lines).map((n) => Number(n) + shift), text: str(s?.text), minutes: Math.round(num(s?.minutes)) })).filter((s) => s.text);
  let steps;
  let loose = false; // Schritte ohne nachprüfbare Zeilen
  if (sameLang) {
    const proofs = lines.filter((l) => evidence(l) && !strange(l));
    const most = new Map(proofs.map((l) => [l, Math.max(...given.map((s) => overlap(l.text, s.text)), 0)]));
    steps = given.map((s) => {
      // Ein Schritt fasst oft mehrere Zeilen zusammen: alle, die fast ganz darin vorkommen, sonst die ähnlichste. Jede Zeile
      // gehört zu dem Schritt, in dem sie wirklich steht, auch wenn die KI sie woanders nennt
      const inside = proofs.filter((l) => words(l.text) >= 3 && overlap(l.text, s.text) >= 0.7);
      let from = proofs.filter((l) => (s.lines.includes(l.n) || inside.includes(l)) && overlap(l.text, s.text) >= most.get(l) * 0.6);
      const own = from.length ? overlap(s.text, from.map((l) => l.text).join(' ')) : 0;
      const best = proofs.map((l) => ({ l, score: overlap(s.text, l.text) })).sort((a, b) => b.score - a.score)[0];
      if (best && best.score >= own + 0.4) from = proofs.filter((l) => l === best.l || inside.includes(l) || (l.para === best.l.para && overlap(l.text, s.text) >= 0.2)); else if (own < 0.2) from = [];
      // Kein Kochwort erkannt, aber der Satz steht so da („1 TL Salz hinzufügen“), manchmal über mehrere kurze Zeilen verteilt
      for (let size = 1; size <= 4 && !from.length && sourceSteps.length; size += 1) {
        const spot = lines.findIndex((_, k) => { const part = lines.slice(k, k + size); return part.length === size && part.every((l) => content(l) && !strange(l)) && overlap(s.text, part.map((l) => l.text).join(' ')) >= (part.every((l) => l.kind === 'text') ? 0.5 : 0.65); });
        if (spot >= 0) from = lines.slice(spot, spot + size);
      }
      // Zeilen, die weit auseinander stehen, gehören selten zum selben Schritt: Es gilt die Stelle, die am besten passt
      const spots = from.sort((a, b) => a.n - b.n).reduce((all, l) => { const last = all[all.length - 1]; if (last && l.n - last[last.length - 1].n <= 6) last.push(l); else all.push([l]); return all; }, []);
      if (spots.length > 1) [from] = spots.map((x) => [x, overlap(s.text, x.map((l) => l.text).join(' '))]).sort((a, b) => b[1] - a[1])[0];
      return { ...s, lines: from.map((l) => l.n) };
    });
    if (!open) steps = steps.filter((s) => s.lines.length);
  } else {
    // Andere Sprache: Stimmen die Zeilenangaben? Dann laufen sie der Reihe nach, und die Zeiten finden sich wieder
    const speaks = /^(?:de|en|ru)$/.test(language) || (!language && [...tongueOf.values()].some(Boolean)); // Nur hier erkennt die App Anweisungen selbst
    const usable = (l) => evidence(l) || (content(l) && ((l.kind === 'ingr' && sourceSteps.length > 1) || (!speaks && l.kind === 'text' && words(l.text) >= 3)));
    steps = given.map((s) => ({ ...s, lines: [...new Set(s.lines)].filter((n) => usable(lines[n - 1])).sort((a, b) => a - b) }));
    const traced = steps.filter((s) => s.lines.length);
    const rising = traced.filter((s, k) => !k || s.lines[0] >= traced[k - 1].lines[0]).length;
    const pairs = traced.flatMap((s) => s.lines.map((n) => [factsIn(s.text), factsIn(lines[n - 1].text)])).filter(([, y]) => y.length);
    const met = pairs.filter(([x, y]) => y.some((f) => x.some((z) => alike(z, f)))).length;
    const sure = traced.length >= given.length * 0.6 && rising >= traced.length * 0.7 && (pairs.length < 2 || met >= pairs.length * 0.5);
    const taught = sourceSteps.some((l) => l.must) || (!speaks && lines.filter((l) => /^(?:step|text)$/.test(l.kind) && words(l.text) >= 5).length > 1);
    if (sure) {
      // Schritte ohne Angabe bekommen die Zeilen, die dazwischen übrig sind
      const taken = new Set(traced.flatMap((s) => s.lines));
      steps.forEach((s, k) => {
        if (s.lines.length) return;
        const from = Math.max(0, ...steps.slice(0, k).flatMap((x) => x.lines));
        const to = steps.slice(k + 1).find((x) => x.lines.length)?.lines[0] ?? Infinity;
        const free = sourceSteps.filter((l) => l.n > from && l.n < to && !taken.has(l.n));
        const next = steps.slice(k).findIndex((x) => x.lines.length);
        s.lines = free.slice(0, Math.ceil(free.length / (next < 0 ? steps.length - k : next))).map((l) => l.n);
      });
      // Steht dort nichts mehr und nennt der Schritt Zeiten, die es in der Vorlage nicht gibt, hat die KI ihn erfunden
      const known = lines.flatMap((l) => factsIn(l.text));
      if (!open) steps = steps.filter((s) => { const own = factsIn(s.text); return s.lines.length || !own.length || own.some((x) => known.some((f) => alike(x, f))); });
    } else {
      loose = true;
      steps = open || taught ? given.map((s) => ({ ...s, lines: [] })) : [];
    }
  }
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
  const many = Number(data?.recipes) > 1; // Mehrere Rezepte auf der Seite: Es zählt nur der Teil, aus dem die KI gelesen hat
  const between = (l, used) => { const all = [...used]; return all.length > 0 && l.n > Math.min(...all) && l.n < Math.max(...all); };
  const groupNames = new Set(ingredients.map((i) => letters(i.group)).filter(Boolean));
  // Andere Sprache: Ist die Übersetzung etwa so lang wie die Vorlage, fehlt nur, was eine Zeit nennt, die nirgends vorkommt
  const size = (all) => all.reduce((n, x) => n + x.text.length, 0);
  const whole = !sameLang && size(steps) >= size(sourceSteps.filter((l) => l.must)) * 0.85;
  const present = steps.flatMap((s) => factsIn(s.text));
  let missing = lines.filter((l) => {
    if (!l.must || !inBlock(l) || strange(l)) return false;
    if (l.kind === 'ingr') {
      if (blind || usedIngr.has(l.n) || groupNames.has(letters(l.text))) return false;
      if (many && !between(l, usedIngr)) return false;
      if (l.sure) return true;
      if (l.loose && !between(l, usedIngr)) return false;
      return l.item?.amount > 0 || between(l, usedIngr) || PANTRY.test(l.text);
    }
    if (open || loose || usedStep.has(l.n) || ((l.loose || many) && !between(l, usedStep))) return false;
    if (whole) { const own = factsIn(l.text); return own.length > 0 && !own.some((f) => present.some((x) => alike(x, f))); }
    return !(sameLang && steps.some((s) => within(l, s.text)));
  });

  const spare = sameLang || open ? 0 : ingredients.filter((i) => !i.line).length;
  if (spare && missing.filter((l) => l.kind === 'ingr').length <= spare) missing = missing.filter((l) => l.kind !== 'ingr');
  const out = { ingredients, steps, missing: fill ? [] : missing };
  if (fill) fillIn(out, missing.filter((l) => l.kind === 'ingr').flatMap((l) => ingredientsOf(l, lang)), missing.filter((l) => l.kind === 'step' && !weave(steps, l, lines)).map((l) => stepOf([l])));
  if (fill && sameLang) lines.filter((l) => l.option && inBlock(l) && !usedIngr.has(l.n)).forEach((l) => { const i = out.ingredients.filter((x) => x.line === l.n - 1).pop(); if (i && !(overlap(l.item.name, `${i.name} ${i.note}`) > 0)) i.note = [i.note, optionOf(l)].filter(Boolean).join(', '); });
  checkTimes(out.steps, lines, lang, sameLang);
  nameGroups(out.ingredients, lines, sameLang ? null : group);
  const proven = (text, line) => (line && line.kind !== 'noise' && (!sameLang || related(text, line.text))) || (sameLang && lines.some((l) => l.kind !== 'noise' && overlap(text, l.text) >= 0.5));
  if (open) out.ingredients.push(...usedInSteps(out, lang));
  // Was schon in einem Schritt oder bei einer Zutat steht, ist kein Tipp mehr
  const allSteps = out.steps.map((s) => s.text).join(' ');
  const again = ({ line, text }) => {
    const said = [...out.steps.filter((s) => s.lines?.includes(line)).map((s) => s.text), ...out.ingredients.filter((i) => i.line === line).map((i) => `${i.name} ${i.note}`)].join(' ');
    const taken = sameLang && said ? stems(text).filter((w) => letters(lines[line - 1].text).includes(w)) : [];
    return (taken.length > 1 && taken.every((w) => letters(said).includes(w))) || (stems(text).length > 2 && overlap(text, allSteps) > 0.8);
  };
  out.tips = list(data?.tips).map((x) => ({ line: num(x?.line), text: str(x?.text) })).filter((x) => x.text && proven(x.text, lines[x.line - 1]) && !again(x)).map((x) => x.text).slice(0, 6);
  return out;
}

// Im Video fällt manches nur beim Kochen: „Tomatenmark dazugeben“ gehört auch auf die Einkaufsliste. Nur Vorräte, die immer gleich heißen
const STAPLES = {
  de: rx(/(?:^|[^\p{L}])(Salz|Pfeffer|Knoblauch|Zwiebeln?|\p{L}*[Öö]l|Butter|Zucker|Mehl|Petersilie|Schnittlauch|Paprikapulver|Zitronensaft|Honig|Senf|Essig|Tomatenmark|Sojasauce|Sojasoße|(?:Gemüse|Rinder|Hühner)brühe)(?!\p{L})/gu),
  en: rx(/(?:^|[^\p{L}])(salt|pepper|garlic|onions?|(?:olive |vegetable )?oil|butter|sugar|flour|parsley|chives|lemon juice|honey|mustard|vinegar|tomato paste|soy sauce|(?:vegetable|beef|chicken) (?:broth|stock))(?!\p{L})/giu),
};
function usedInSteps({ ingredients, steps }, lang) {
  const have = ` ${ingredients.map((i) => `${i.name} ${i.note}`).join(' ').toLowerCase()} `;
  const core = (w) => w.toLowerCase().replace(/^.*(?=(?:öl|brühe)$)|^(?:olive|vegetable|beef|chicken) /u, '').replace(/^(zwiebel|onion)[ns]$/, '$1');
  const names = steps.flatMap((s) => [...s.text.matchAll(STAPLES[lang] || /$^/g)].map((m) => m[1]));
  return names.filter((x, k) => !have.includes(core(x)) && names.findIndex((y) => core(y) === core(x)) === k).slice(0, 8).map((name) => ({ line: 0, amount: 0, amountMax: 0, about: false, unit: '', name: capital(name), note: '', group: '' }));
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

// „Für das Teig“: Beim Übersetzen verwechselt die KI manchmal den Artikel
const ARTICLES = [['den', 'teig|boden|belag|guss|salat|auflauf|kuchen|dip|reis|sud|rand|überzug|spieß'], ['die', 'füllung|soße|sauce|marinade|creme|glasur|dekoration|deko|panade|brühe|suppe|mayonnaise|beilage|schicht|kruste|zubereitung'], ['das', 'topping|fleisch|gemüse|dressing|frosting|hähnchen|püree|pesto|hackfleisch|biskuit|servieren']];
const rightArticle = (group) => group.replace(/^Für (?:den|die|das) (\p{L}+)$/u, (all, noun) => { const [article] = ARTICLES.find(([, words]) => new RegExp(`^(?:${words})$`, 'iu').test(noun)) || []; return article ? `Für ${article} ${noun}` : all; });
// Zwei Teile einer Vorlage können gleich heißen („Teig:“ für Boden und Deckel). Jeder zusammenhängende Teil bekommt darum einen eigenen Schlüssel
const stretches = (lines) => { let n = 0; return lines.map((l, k) => { if (k && l.group !== lines[k - 1].group) n += 1; return `${n}|${l.group}`; }); };
// Gruppen einheitlich: Was in der Vorlage unter einer Überschrift steht, bekommt denselben Namen. Eine einzige Gruppe für alles ist keine.
// names: Übersetzung der Überschriften, null bei gleicher Sprache
function nameGroups(ingredients, lines, names) {
  const parts = stretches(lines);
  ingredients.forEach((i) => {
    const own = lines[i.line - 1]?.group;
    if (own && !(i.group && EXTRAS.test(bare(lines[i.line - 1].text)))) i.group = names ? names.get(parts[i.line - 1]) || names.get(own) || '' : own;
  });
  const all = new Set(ingredients.map((i) => i.group));
  if (all.size === 1) ingredients.forEach((i) => { i.group = ''; });
}

// Steht das Rezept vollständig da: mehrere Zutaten mit Menge und mindestens zwei Arbeitsschritte?
export function isWhole(src) {
  const count = (kind, test) => src.lines.filter((l) => l.kind === kind && l.must && test(l)).length;
  return count('ingr', (l) => l.item.amount) >= 3 && count('step', () => true) >= 2 && !onlyBaking(src.lines.filter((l) => l.kind === 'step').map((l) => l.text));
}

// „Ofen auf 180 Grad vorheizen, 45 Minuten backen, abkühlen lassen“: Da steht nur das Backen, die Zubereitung fehlt
const BAKING = rx(`(?:^|[^\\p{L}])(?:${[
  '(?:in|im) (?:den |die |dem |der )?(?:\\p{L}+ )?(?:ofen|backofen|airfryer|heißluftfritteuse) (?:geben|schieben|stellen|lassen)|\\p{L}*(?:ofen|öfen)s?|airfryer|heißluftfritteuse|(?:auf|vor)\\p{L}*heiz\\p{L}*|(?:ge|aus|fertig)?back(?:en|t|zeit|dauer)?|grad|umluft|(?:ober|unter|ober-?(?: ?/ ?|und |u\\. ?)unter)(?:hitze)?|heißluft|hitze|temperatur|minuten?|min|std|stunden?|schiene|mittler\\p{L}*|stäbchen\\p{L}*|gold\\p{L}*|braun|\\p{L}*(?:form|blech)|(?:ge|ein)?fett\\p{L}*|backpapier|(?:zu|ab)gedeckt|ohne|alufolie|deckel|(?:an|fertig)?braten|frittieren|\\p{L}*kuchen|(?:ab|aus)kühlen|lass(?:en|t)|lässt|wird|stellen|etwa|circa|dann|danach|anschließend|vollständig|ganz|(?:nach)?ziehen|ausgeschaltet\\p{L}*|\\p{L}*zucker\\p{L}*|dekorieren|verzieren|bestäuben|bestreuen|servieren|genießen|fertig|für|bei|auf|den|die|das|der|dem|und|oder|nach|mit|noch',
  'oven|air ?fryer|preheat\\p{L}*|bak(?:e|ed|ing)|fry|fried|degrees?|fan|minutes?|mins?|hours?|until|golden|toothpick|skewer|comes|out|clean|cool|completely|rack|cake|tin|pan|tray|greased?|lined?|parchment|paper|serve|enjoy|remove|from|let|the|for|and|then|with|about|into|medium|high|heat',
  '(?:в|на)?духов\\p{L}*|(?:разо|ра[зс]о)гре\\p{L}*|(?:вы|за)пека\\p{L}*|градус\\p{L}*|мин(?:ут\\p{L}*)?|час\\p{L}*|температур\\p{L}*|форм\\p{L}*|противень|румян\\p{L}*|корочк\\p{L}*|золотист\\p{L}*|(?:об|по)?жар(?:ить|им)|огн\\p{L}*|средн\\p{L}*|слаб\\p{L}*|сильн\\p{L}*|ориентируйтесь|сво\\p{L}+|диаметр\\p{L}*|смаз\\p{L}*|присып\\p{L}*|маслом|растительным|сливочным|пирог\\p{L}*|готовност\\p{L}*|остудить|при|для|или|затем|потом',
].join('|')})(?!\\p{L})`, 'giu');
export function onlyBaking(texts) {
  if (!texts.length || texts.length > 4) return false;
  const rest = texts.flatMap(sentences).map((x) => (x.replace(BAKING, ' ').replace(BAKING, ' ').match(/\p{L}{3,}/gu) || []).join(' '));
  return words(rest.join(' ')) <= 12 && !rest.some(isAction);
}

// „1 loaf“, „1 Springform“: ein Ganzes, keine Portionen
const WHOLE_ONE = rx(/^\D{0,20}[1-3]\D*(?:loa(?:f|ves)|cakes?|pies?|tarts?|batch(?:es)?|trays?|pans?|kuchen|torten?|brote?|laibe?|zöpfe?|zopf|blech|backblech|form|springform|gläser|glas|liter|буханк\p{L}*|торт\p{L}*|пирог\p{L}*)(?!\p{L})(?!.*(?:portion|person|serv|slice|piece|stück|порци))/iu);
// Portionen, die in der Vorlage stehen („für 4 Personen“, „Serves 4“, „9 Brötchen“)
const ONE_OF_IT = rx(/(?:nährwert|makro|macro|nutrition|kcal|kalorien|calorie|кбжу|калори|пищев)\p{L}*[^\p{L}\d]{0,6}(?:für |pro |per |на )?1 ?(?:portion|person|serving|порци)\p{L}*/giu); // „Nährwerte (1 Portion):“
const WORD_SERVINGS = WORD_NUMBERS.slice(3).map(([n, re]) => [n, rx(`(?:${re.source}) (?:portion|person|leute|serving|people|порци|персон)`, 'iu')]); // „für vier Personen“
function servingLines(src) {
  // Auf einer ganzen Seite zählt nur die Umgebung der Zutaten, nicht die Kommentare darunter
  const list = runs(src.lines.filter((l) => l.kind === 'ingr' && l.must), 5).sort((a, b) => b.length - a.length)[0] || [];
  const near = (l) => !l.loose || !list.length || (l.n > list[0].n - 40 && l.n < list[list.length - 1].n + 6);
  // „Den Teig in 4 Portionen teilen“ sagt nicht, für wie viele das Rezept reicht
  const says = (l) => !/^(?:ingr|noise)$/.test(l.kind) && (l.kind !== 'step' || /(?:für|ergibt|ergeben|reicht|serves?|makes|feeds|на) (?:ca\.? ?|etwa |about )?\d/iu.test(l.text));
  return [src.facts?.yield, ...src.lines.filter((l) => says(l) && near(l)).map((l) => l.text.replace(ONE_OF_IT, ' '))].filter(Boolean);
}
// „Zutaten für 40 Stück“, „Für 12 Brötchen“, „makes 24 cookies“: Das sind Stücke, keine Portionen
const PIECES = rx(`(\\d+)(?: ?(?:[-–]|bis|to|oder|or) ?(\\d+))? ?(?:(?:(?:mittel)?große?n?|kleinen?|large|small|medium|mini) ?-?)?(?:stück(?:e|chen)?|stk|pieces?|pcs|\\p{L}*(?:kekse?|plätzchen|muffins?|cookies?|brötchen|waffeln?|pfannkuchen|pancakes?|cupcakes?|bällchen|teilchen|schnecken|hörnchen|kipferl|makronen|pralinen|donuts?|krapfen|berliner|knödel|klö(?:ß|ss)e|frikadellen|buletten|croissants?|brownies?|riegel|crêpes?|fladen|balls?|rolls?|biscuits?|buns?)|штук\\p{L}{0,2}|шт|печень\\p{L}*|булоч\\p{L}*|пирожк\\p{L}*|блин\\p{L}*|котлет\\p{L}*|сырник\\p{L}*|шарик\\p{L}*|конфет\\p{L}*|кекс\\p{L}*|вафел\\p{L}*)(?!\\p{L})`, 'giu');
const FOR_THEM = rx(/(?:(?:^|[^\p{L}])(?:für|for|makes|made|yields?|ergibt|ergeben|ergab|macht|reicht|на|выход|получ\p{L}*|zutaten|ingredients|ингредиенты)|\()\P{L}{0,3}(?:(?:ca|etwa|about|около|примерно)\.? ?)?$/iu);
const EATERS = rx(/(\d+)(?: ?(?:[-–]|bis|to|oder|or) ?(\d+))? ?(?:\p{L}+ )?(?:portion|person|serving|people|порци|персон|чел)/giu);
export function piecesIn(src, n) {
  const says = (re) => servingLines(src).some((x) => [...x.matchAll(re)].some((m) => Number(m[1]) === n || Number(m[2]) === n));
  return n > 1 && says(PIECES) && !says(EATERS);
}
export function servingsIn(src) {
  const text = servingLines(src).join('\n');
  const out = [];
  for (const m of text.matchAll(/(\d+)(?: ?(?:-|–|bis|to) ?(\d+))? ?(?:portion|person|pers(?!\p{L})|serving|people|stück|personne|kişi|porcj|osób|racion|порци(?!он)|персон|чел|кус(?:ок|ков|ка)(?!\p{L}))/giu)) out.push(Number(m[1]), Number(m[2] || 0));
  for (const m of text.matchAll(PIECES)) if (FOR_THEM.test(m.input.slice(Math.max(0, m.index - 30), m.index))) out.push(Number(m[1]), Number(m[2] || 0)); // „Zutaten (für ca. 30 Kekse)“
  for (const m of text.matchAll(/(?:made|makes|serves|ergibt|ergeben|ergab|für|на) (?:about |ca\.? ?|etwa )?(\d+)(?: \p{L}+){1,2} (?:portion|serving|порци)/giu)) out.push(Number(m[1])); // „This made 8 small lunch servings.“
  for (const m of text.matchAll(/^\P{L}*(?:für|for|на|для) (?:ca\.? ?|etwa |about )?(\d+)(?: ?(?:-|–|bis|to) ?(\d+))? (?!(?:min|std|stund|hour|tage?|days?|час|мин|grad|cm|см|g|kg|ml|l|г|мл|bleche?|formen?|gläser|glas|liter)(?!\p{L}))\p{L}{3,}(?: \p{L}+)?(?:,? (?:brauchst|benötigst|braucht|benötigt|you need|нужно|понадобится)[^\n]*)?:?\s*$/gimu)) out.push(Number(m[1]), Number(m[2] || 0)); // „Für 8 Brötchen benötigst du:“
  WORD_SERVINGS.forEach(([n, re]) => { if (re.test(text)) out.push(n); });
  for (const m of text.replace(/(?:^|[^\p{L}])(?:per|pro|je|на) (?:portion|serving|порци\p{L}*|person)/giu, ' ').matchAll(/(?:^|[^\p{L}])(?:portionen|personen|serves|servings?|yields?|ergibt|порци[йия]|makes|porzioni|personnes|raciones|rezept für|zutaten für|ingredients for)[^\d\n]{0,12}(\d+)(?: ?(?:-|–|bis|to) ?(\d+))?(?![\d ]*(?:cm|см|-?er |zentimeter|zoll|inch|bleche?|formen?|gläser|glas|liter|brote?|laibe?|kuchen|torten?|trays?|loa(?:f|ves)|jars?|min(?:uten?|utes?|s)?|std|stunden?|h(?:ours?|rs?)?|мин\p{L}*|час\p{L}*|k?cal|m?g|kg|ml|gramm|kalorien|kohlenhydrate|protein|eiweiß|г|гр|мл|ккал)(?!\p{L}))/gimu)) if (m[1] !== '1' || /^ ?(?:portion|person|serving|порци|персон)/iu.test(m.input.slice(m.index + m[0].length)) || !/^ ?\p{L}/u.test(m.input.slice(m.index + m[0].length))) out.push(Number(m[1]), Number(m[2] || 0)); // nicht „Rezept für 1 Gratin“
  if (/^\P{L}*(?:zutaten|ingredients|ингредиенты)(?!\p{L})[^\n]* (?:pro|per|je|на) (?:portion|person|serving|порци)/imu.test(text)) out.unshift(1); // „Zutaten Bowl pro Portion:“
  // „1 große Brezel“ sagt nicht, für wie viele sie reicht
  const whole = /^\D*1(?!\d)\D*$/.test(src.facts?.yield || '') && /\p{L}{3}/u.test(src.facts.yield.replace(/portion\p{L}*|person\p{L}*|servings?|people|порци\p{L}*|персон\p{L}*|(?:^|[^\p{L}])(?:für|for|makes|serves|ergibt|yields?|about|etwa)(?!\p{L})/giu, ' '));
  if (src.facts?.yield && !whole && !WHOLE_ONE.test(src.facts.yield)) numbersIn(src.facts.yield).forEach((n) => out.push(n));
  return [...new Set(out)].filter((n) => n >= 1 && n <= 100);
}

// ---------- Nährwerte aus dem Beitrag: „837kcal, 63g K, 105g E, 16g F“ oder „Kcal: 612“, darunter „Protein: 52g“ …
const SAYS = [
  ['calories', 'k?cals?|kalorien|calories|калори\\p{L}*|ккал'], ['proteinContent', 'proteine?|eiwei(?:ß|ss)|ew|белк\\p{L}*|[peб]'], ['carbohydrateContent', '(?:net )?carbs?|carbohydrates?|kohlenhydrate|kh|углевод\\p{L}*|[kcу]'],
  ['fatContent', 'fett|fats?|fe|жир\\p{L}*|[fж]'], ['fiberContent', 'ballaststoffe?|fib(?:er|re)|клетчатк\\p{L}*'],
].map(([key, name]) => ({ key, before: rx(`(\\d+(?:[.,]\\d+)?) ?(?:g|gr|gramm|г)? ?(?:${name})(?!\\p{L})`, 'iu'), after: rx(`(?:^|[^\\p{L}])(?:${name})[^\\p{L}\\d]{0,8}(?:(?:ca|etwa|about|около)\\.? ?)?(\\d+(?:[.,]\\d+)?)`, 'iu') }));
const NUTRI_WORD = rx(/nährwert|makro|macro|nutrition|k?cal(?!\p{L})|kalorien|calories|кбжу|калори|ккал|пищев/iu);
const PER = [
  ['piece', rx(/(?:pro|je|per|na|на) ?(?:1 )?(?:\p{L}+ ){0,2}\p{L}*(?:stück|stk|piece|slice|scheibe|kipferl|kekse?|plätzchen|cookie|muffin|bällchen|ball|riegel|bar|schnitte|waffel|waffle|pancake|donut|brownie|praline|кусоч|штук|печень)(?!\p{L}{3})/iu)],
  ['portion', rx(/(?:pro|je|per|an?|each|на|в (?:одной|1)) ?(?:1 )?(?:portion|person|serving|serve(?!\p{L})|meal|bowl|teller|glas|jar|wrap|burger|burrito|quesadilla|sandwich|box|порци)|(?:^|[^\p{L}\d])1 (?:portion|meal|serving|bowl|порци)/iu)],
  ['100', rx(/(?:^|[^\p{L}])(?:pro|per|je|auf|in|für|for|на|в|à|a) (?:ca\.? ?)?100 ?(?:g|gr|gramm|ml|г|гр|мл)(?!\p{L})|(?:^|[(\n])[^\p{L}\d\n]*100 ?(?:g|gr|gramm|ml|г|гр|мл)[^\p{L}\n]*(?:$|\n|\))/iu)], // nicht „Eiweiß 100 g“
  ['all', rx(/insgesamt|gesamt|(?:^|[^\p{L}])(?:total|alles|komplett|ganze[nrsm]?|whole|entire|на вс[её]|всего)(?!\p{L})/iu)],
];
const SLASHED = rx(/(к)?б ?\/? ?ж ?\/? ?у\P{L}*?(\d+(?:[.,]\d+)?(?: ?\/ ?\d+(?:[.,]\d+)?){2,3})/iu); // „Б/Ж/У: 12/8/14“, „КБЖУ: 181/12/8/14“
function saidIn(line) {
  const out = {};
  const text = PER.reduce((s, [, re]) => s.replace(re, ' '), line.replace(SLASHED, (all, first, list) => { const n = list.split('/'); return n.length === (first ? 4 : 3) ? `${first ? `${n.shift()} ккал, ` : ''}Б ${n[0]}, Ж ${n[1]}, У ${n[2]} ` : all; }));
  text.split(/[|/;•·+]|,(?!\d)|\s[–—-]\s|\s(?:und|and|и|bei)\s/u).forEach((part) => {
    const numbers = (part.match(/\d+(?:[.,]\d+)?/g) || []).length;
    const labelFirst = /^[^\p{L}\d]*\p{L}/u.test(part);
    if (numbers) SAYS.forEach(({ key, before, after }) => {
      const m = (numbers < 2 || !labelFirst ? part.match(before) : null) || (numbers < 2 || labelFirst ? part.match(after) : null);
      if (m && out[key] === undefined) out[key] = toNumber(key === 'calories' ? m[1].replace(/^(\d)\.(\d{3})$/, '$1$2') : m[1]);
    });
  });
  return out;
}
// Liefert die Werte je Portion (oder je 100 g) so, wie sie auch auf Rezeptseiten stehen, sonst null.
// guess: geschätzte Kalorien je Portion. Damit klärt sich, ob die Werte für alles gelten, wenn das nicht dabeisteht
export function nutritionIn(src, servings = 0, guess = 0) {
  const zones = [];
  let joined = -1;
  src.lines.forEach((l, i) => {
    if (l.loose || i === joined || /^(?:ingr|step)$/.test(l.kind)) return;
    const next = !/\d/.test(l.text) && /:\P{L}*$/u.test(l.text) && words(l.text) <= 3 && src.lines[i + 1]; // „Kcal:“ / „612“
    if (next && /^\P{L}*\d[^\p{L}]*(?:k?cal|ккал)?\P{L}*(?:(?:pro|per|je|на) \p{L}+\P{L}*)?$/iu.test(next.text)) joined = i + 1;
    const text = joined === i + 1 ? `${l.text} ${next.text}` : l.text;
    const said = saidIn(text);
    const keys = Object.keys(said);
    if (!keys.length || !(said.calories || keys.length > 1 || words(text) <= 4)) return;
    const last = zones[zones.length - 1];
    const goesOn = last && l.n - last.end <= 2 && !keys.some((k) => k in last.said);
    if (goesOn) { Object.assign(last.said, said); last.end = joined === i + 1 ? next.n : l.n; last.text += `\n${text}`; } else zones.push({ said, end: joined === i + 1 ? next.n : l.n, text: [src.lines[i - 2], src.lines[i - 1]].filter((x) => x && !/^(?:ingr|step)$/.test(x.kind) && (x.n > (last?.end || 0)) && NUTRI_WORD.test(x.text)).map((x) => x.text).concat(text).join('\n') });
  });
  const list = zones.filter(({ said, text }) => {
    const { calories, proteinContent: p, carbohydrateContent: c, fatContent: f } = said;
    if (!(calories >= 15 && calories < 9000)) return false;
    const sum = (p || 0) * 4 + (c || 0) * 4 + (f || 0) * 9;
    if (sum > calories * 1.4) return false; // „nur 90 Kalorien und 80 g Protein“
    if (p !== undefined && c !== undefined && f !== undefined) return sum >= calories * 0.6;
    return p !== undefined || c !== undefined || f !== undefined || PER.some(([, re]) => re.test(text));
  }).map((z) => ({ said: z.said, per: PER.find(([, re]) => re.test(z.text))?.[0] || '' }));
  const best = list.find((z) => z.per === 'portion') || list.find((z) => !/^(?:100|piece)$/.test(z.per)) || list[0];
  if (!best) return null;
  const { said, per } = best;
  if (per === '100') return { ...said, servingSize: '100 g' };
  if (per === 'piece') return servings >= 6 ? said : null; // je Keks, nur wenn auch die Portionen Kekse sind
  const far = (kcal) => Math.abs(Math.log(kcal / guess));
  const whole = per === 'all' || (!per && servings > 1 && (guess ? far(said.calories / servings) + 0.3 < far(said.calories) : said.calories > 1300));
  if (!whole) return said;
  return servings ? Object.fromEntries(Object.entries(said).map(([k, v]) => [k, v / servings])) : null;
}

// ---------- Beschreibung ohne KI: höchstens zwei ganze Sätze aus der Beschreibung der Seite, ohne Werbung für die Seite und ohne Zutatenliste
const SITE_TALK = rx(/bewertung|(?:rezept|recipe|es|it) (?:schon )?(?:ausprobiert|nachgekocht|nachgebacken)\?|schreib\p{L}* (?:uns|mir)|(?:uns|mir) (?:gerne )?(?:in den|einen) kommentar|per e-?mail|(?:tried|made|make|love|rate) this recipe|(?:have|if) you (?:tried|try|made|make) (?:this|it)|leave (?:a|us a|me a) (?:comment|review|rating|note)|let (?:me|us) know|(?:отличный|этим|вареников) рецепт|рецепт(?:ом|ами) \p{L}+|наслаждайтесь|portionsrechner|jetzt (?:entdecken|ausprobieren)|nachrichten|cookidoo|klick|leggi su|(?:findest|findet|finden|siehst|gibt es) (?:\p{L}+ )?hier(?!\p{L})|inspirieren|(?:^|\s)hier (?:erfährst|erfahrt|erfahren|findest|findet|finden|kommt|haben wir)|erfahr(?:t|e|en sie) (?:hier|mehr)|(?:recipe|video)s? (?:video )?above|newsletter|verabschiedet|vielen dank|(?:^|\s)verlag(?!\p{L})|с фото|[cс]остав|кулинарный рецепт/iu);
const SHORT_WORD = rx(/(?:^|[\s(])(?:\p{L}|ca|bzw|inkl|nr|dr|st|evtl|min|std|approx)$/iu);
export function introOf(text) {
  const all = tidy(text);
  const parts = all.replace(/([.!?…]+["“”»)]?)\s*(?=["„“(]?\p{Lu})/gu, (m, end, at) => (SHORT_WORD.test(all.slice(Math.max(0, at - 7), at)) ? m : `${end}\n`)).split('\n').map((x) => x.trim());
  const good = parts.filter((x) => x && x.length <= 260 && !SITE_TALK.test(x) && measuresIn(x).length < 2 && !/(?:\.{3}|…)$/.test(x));
  return good.slice(0, 2).join(' ').replace(/\s*»$/, '');
}

// ---------- Name des Gerichts ohne KI: aus dem Titel des Videos oder der Seite, sonst aus den Zeilen über den Zutaten
const TITLE_SPLIT = rx(`[|•·↓]+|\\s/\\s|${EMOJI}+|\\s[–—-]+\\s|//|[!?…:]+(?=\\s|$)|\\.+(?=\\s|$)`, 'u');
// „Was sind eure Lieblingsgerichte“ und „Eins meiner Favoriten“ sind keine Namen
const CHATTY = rx(/(?:^|[^\p{L}])(?:ich|du|ihr|wir|sie|mich|mir|dir|euch|uns|(?:m|d|s)ein\p{L}*|eu(?:er|re)\p{L}*|unser\p{L}*|ist|sind|war|wird|werden|hat|haben|habt|kannst|könnt|schmeckt|geht|gibt|macht|gelingt|gelingen|dauert|schmecken|müssen|muss|musst|müsst|sollt\p{L}*|willkommen|i|you|my|your|we|our|is|are|was|will|it|it['’]s|this|these|welcome|я|мы|вы|ты|мой|моя|моё|мои|наш\p{L}*|ваш\p{L}*|это|эт(?:от|а|и|ой|ого|им|их|у)|меня|нас|вас|вам|вами|кто|когда|пока|очень|will be|they(?:’|')?(?:re)?)(?!\p{L})|^(?:perfekt|ideal|perfect|great) (?:für|als|zu[mr]?|for|as|to)(?!\p{L})|^(?:was|wie|warum|wer|what|how|why|как|что|но|итак|сейчас|сегодня|сделано|nun|leute|sorry|und|да|нет|ну|вот|а|и)(?!\p{L})/iu);
// Grüße, Werbung und Verweise über dem Rezept
const NOT_A_DISH = rx(/(?:perfekt|ideal|bestens|super|gut) geeignet|vorbestell|pre-?order|(?:recipe|rezept) here|happy (?:baking|cooking)|^\P{L}*(?:(?:unbezahlte )?(?:anzeige|werbung) ?\/|(?:sure|certainly|absolutely|of course|gerne?|klar|natürlich|selbstverständlich|конечно|разумеется|с удовольствием)(?!\p{L})(?: \p{L}+)?\P{L}*$|(?:dann |jetzt |komm(?:t)? )?(?:schau|folg|follow|speicher|save|klick|link|abonn|subscribe|like|teil[et])|guten (?:morgen|tag|abend)|hallo|hey|hi(?!\p{L}))|hier (?:geht|gibt|findest|kommst)|hier (?:(?:nochmal|noch mal|ist|kommt|auch|nun|jetzt|wie versprochen) )*(?:das |mein |unser )?(?:ganze |genaue |komplette )?rezept|rezepte gefallen|mich unterstützen|rezept (?:unten|in der)|recipe (?:below|in caption)|aufgepasst|(?:vergiss|vergesst) (?:\p{L}+ )?nicht|nicht vergessen|don[’']?t forget|save (?:it|this) (?:for|to)|сохран|не забыва|не забуд|делюсь|листай|жмите|пальчик|палец вверх|подписк|комментари|отзыв|артикул|промокод|скидк|набор (?:специй|приправ)|rabatt|gutschein|gewinnspiel/iu);
const NO_NAME = rx(/^(?:und )?so+ (?:geht(?:[’']?s| es| das)|wird(?:[’']?s| es) gemacht|mache? ich(?: es| das|[’']?s)?)$|^(?:ja |nur |in |only |just )?\d+(?: ?[-–] ?\d+)?[- ]?(?:sekunden?|sek|minuten?|min|stunden?|std|seconds?|minutes?|mins?|hours?|сек\p{L}*|мин\p{L}*|час\p{L}*)$|^\d+ ?(?:g|gr|г)? ?(?:eiweiß|eiweiss|protein|kcal|kalorien|calories|carbs|fett|белка|ккал)$|^(?:(?:das|die|der|zum|hier|diese?s?|ein|eine|einfache?s?|schnelle?s?|leckere?s?|bestes?|the|best|easy|quick) )*(?:full|complete|komplettes?|ganzes|vollständiges?|ausführliches?|written|detailed|rezept\p{L}*|recipes?|рецепт\p{L}*|anzeige|werbung|unbezahlte werbung|ad|shorts|zutaten|zubereitung|ingredients|video|kochen|backen|essen|food|gerichte?|speisen?|snacks?|mahlzeit(?:en)?|variante|ideen?|beste|leckerei(?:en)?|kuchen|dessert|mittagessen|abendessen|frühstück|dinner|lunch|breakfast|(?:stich|stitch|duett?)(?: (?:mit|with))?|schwierigkeit\p{L}*|difficulty|сложность|niveau|kategorie|category|категория|küche|cuisine|кухня|nährwerte?|portion(?:en)?|servings?|порци[яий]|einfach|leicht|mittel|easy|medium|легко|просто|\p{L}*zeit|time|время)(?: ?[/&+] ?\p{L}+)*$/iu);
// Ein Name hört nie mit „den“ oder „für“ auf, das ist ein halber Satz
const OPEN_END = rx(/(?:^|[^\p{L}])(?:d(?:er|ie|as|en|em|es)|eine?[nrms]?|für|bei|zu[mr]?|auf|aus|im|in|am|an|dass|weil|wenn|um|the|a|an|for|of|to|at|in|your|my|на|в|для|из|что|чтобы)\P{L}*$/iu);
const AD_CODE = rx(/rabatt|(?:^|[^\p{L}])codes?(?!\p{L})|gutschein|discount|промокод|скидк/iu);
// So gut wie jedes Video nennt sie, sie sagen nichts über das Gericht (ohne Umlaute, siehe fold)
const MEAL = /рецепт|вкусн|быстр|прост|полезн|завтрак|обед|ужин|minutes?|ready|protein|fitne|gesund|viral|trend|thermom|airfry|fruhst|abendess|mittag|dessert|breakf|dinner|lunch|essen|kochen|backen|rezept|recipe|einfac|schnel|lecker|perfek|beste/u;
const EMPTY_WORDS = rx(/^(?:(?:sehr|super|ganz|so|und|einfach\p{L}*|schnell\p{L}*|lecker\p{L}*|perfekt\p{L}*|gesund\p{L}*|very|easy|quick|and|tasty|максимально|быстро|вкусно|просто|и|очень|вс[её]|легко|со?|вкусом|любовью)\P{L}*)+$/iu); // „Sehr einfach und schnell“
const DISH_TAG = /(?:marmelade|konfitüre|fruchtaufstrich|sirup|варенье|auflauf|kuchen|suppe|salat|pfanne|torte|brot|brötchen|curry|eintopf|gratin|lasagn[ea]|pizza|bowl|burger|wraps?|cookies?|kekse|plätzchen|schnitten|muffins?|brownies?|cake|pie|soup|salad|stew|bread|sandwich|tacos?|quesadillas?|risotto|gulasch|frikassee|geschnetzeltes|rouladen|frikadellen|klöße|knödel|schnitzel|braten|bällchen|sticks|nudeln|spaghetti|gnocchi|waffeln|pfannkuchen|pancakes?|omelett|toast|tiramisu|schnecken?|börek|lahmacun|maultaschen|spätzle|ravioli|carbonara|bolognese|paella|wedges|kroketten|donuts?|krapfen|croissants?|focaccia|windbeutel|gugelhupf|lebkuchen|zimtsterne|makronen|(?:ofen|fächer|brat|back|folien|knusper)kartoffeln|cheesecake|ramen|chili|dal|dahl|tarte|quiche|flammkuchen|strudel|krüstchen|kipferl|stollen|zopf|puffer|fritters|rösti|crumble|granola|porridge|shakshuka|falafel|dip|суп|борщ|кекс|салат|пирог|торт|тарт|рулет|галета|зефир|рагу|гуляш|лазанья|чизкейк|пицца|оладьи|плов|печенье|блины|оливье|под шубой|винегрет|запеканка|медовик|медівник|наполеон|пельмени|вареники|голубцы|шашлык|манты|хинкали|хачапури|чебуреки|пирожки|блинчики|шарлотка|эклеры|солянка|рассольник|окрошка|холодец|зразы|тефтели|фрикадельки|отбивные|жаркое|омлет|пирожное|пончики|вафли|самса|лагман|шаурма|кебаб|котлеты|лепешки|лепёшки|сырники)$/iu;
const ONLY_KIND = rx(`^(?!медовик|медівник|наполеон|солянка|рассольник|окрошка|холодец|шарлотка)${DISH_TAG.source}`, 'iu'); // „#plätzchen“ sagt weniger als „diese Schoko Krüstchen“
const ABBREVIATION = /^(?:[BCDFGHJKLMNPQRSTVWXZ]{2,4}|NYC?|USA|EU|DIY|UHT|ABC|IPA|ACV|OJ|EVOO)$/; // „BBQ“, „TK“, „XXL“ bleiben groß
const FOOD_ADJECTIVE = /^(?:lecker|einfach|schnell|cremig|knusprig|saftig|fluffig|gesund|vegan|vegetarisch|perfekt|best|frisch|gefüllt|gebraten|gebacken|überbacken|klassisch|original|traditionell|warm|kalt|süß|herzhaft|scharf|würzig|zart|luftig|weich|leicht|schokoladig|fruchtig|selbstgemacht|hausgemacht|cremigst|knusprigst|saftigst)(?:e[rsnm]?)$/iu;
const SMALL_WORDS = /^(?:mit|und|ohne|aus|in|im|vom|von|zu|zum|zur|für|auf|à|la|der|die|das|den|dem|with|and|for|of|the|on|to|a|an|or|с|со|и|из|на|в|без|по|для|от)$/iu;
// „KNUSPRIGE KARTOFFELBÄLLCHEN mit Dip“ → „Knusprige Kartoffelbällchen mit Dip“, „BBQ“ bleibt
export function calmCaps(s) {
  const small = (w) => (/[İıŞşĞğ]/.test(s) ? w.toLocaleLowerCase('tr') : w.toLowerCase());
  const oneCase = s === s.toUpperCase();
  const nextToCaps = (at, end) => /^[ -]\p{Lu}{4}/u.test(s.slice(end, end + 5)) || /\p{Lu}{4}[ -]$/u.test(s.slice(Math.max(0, at - 5), at)); // „LOW CARB Pizza“
  return s.replace(/[\p{L}\p{M}]+/gu, (w, at) => {
    const [, loud] = w.match(/^(\p{Lu}{3,})\p{Ll}{3,}$/u) || [];
    if (loud && !ABBREVIATION.test(loud)) return w.charAt(0) + small(w.slice(1)); // „ROTkohlrouladen“
    if (oneCase && at && FOOD_ADJECTIVE.test(w)) return small(w); // „TRAUMHAFT LECKERES HIMBEER TIRAMISU“
    if (w !== w.toUpperCase() || ABBREVIATION.test(w)) return w;
    if (!(w.length > 3 || (oneCase && s.length > 12) || (w.length > 1 && (SMALL_WORDS.test(w) || nextToCaps(at, at + w.length))))) return w;
    return at && (SMALL_WORDS.test(w) || (/[а-яё]/iu.test(w) && !/[«„“"]/.test(s[at - 1]))) ? small(w) : w.charAt(0) + small(w.slice(1)); // „Торт «Медовик»“
  });
}
// Auch kurze Namen: „100 ML ÖL“, „СЫР 200 Г“
export const calmName = (s) => (s.length > 1 && s.length < 4 && s === s.toUpperCase() && !ABBREVIATION.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : calmCaps(s));
const shorten = (s, max) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, '').replace(/[\s,;:–-]+$/, '')}…`);
// „Lara (3) zeigt, wie man ganz einfach ein leckeres Tiramisu Dessert …“, „Вы просили этот рецепт: знаменитый французский сахарный пирог“
const dishInside = (text) => {
  const ru = [...text.matchAll(/(?:^|[^\p{L}])((?:\p{L}+(?:ый|ий|ой|ая|яя|ое|ее|ые|ие) ){0,3})(\p{L}{3,})(?!\p{L})( (?:из|с|со) (?:\p{L}+(?:ого|его|ой|ей|ых|их|ым|им|ыми|ими) )?\p{L}{3,})?/giu)].filter((m) => /[а-яё]/iu.test(m[2]) && DISH_TAG.test(m[2])).map((m) => `${m[1]}${m[2]}${m[3] || ''}`);
  const all = text.replace(/[#@]\S+/g, ' ').match(/[\p{L}-]+/gu) || [];
  const de = all.map((w, i) => (/^\p{Lu}.{3,}[a-zäöüß]$/u.test(w) && DISH_TAG.test(w) && !NO_NAME.test(w) ? (/^\p{Lu}\p{Ll}{3,}$/u.test(all[i - 1] || '') && !DISH_TAG.test(all[i - 1]) && text.includes(`${all[i - 1]} ${w}`) && !/^(?:heute|hier|diese\p{L}*|(?:m|d|s)?ein\p{L}*|unser\p{L}*|euer|eure\p{L}*|lecker\p{L}*|rezept\p{L}*|this|these|with|the)$/iu.test(all[i - 1]) ? `${all[i - 1]} ${w}` : w) : '')).filter(Boolean);
  return ru[0] || de.sort((a, b) => b.length - a.length)[0] || '';
};
const NO_TITLE_LINE = rx(/^\P{L}*(?:(?:das|dieses|the|this|die) (?:rezept|recipe|menge|zutaten) )?(?:reichen für|serves|makes|ergibt|reicht für|yields?|порци[яий])\P{L}*\d|^\P{L}*(?:by|von|автор|foto|фото)\s*:?\s*@/iu); // „Serves 4“, „By: @koch“
const EMOJI_INSIDE = rx(`(\\p{L}) ?${EMOJI}+ ?(?=(?:mit|und|auf|aus|with|and|on|в|с|со|и|из|на|под|от) \\p{L})`, 'giu');
const nameOf = (s) => tidy(s.replace(/\s*[([*]\s*(?:anzeige|(?:unbezahlte )?werbung|reklame|реклама)\P{L}*$/iu, '').replace(/(?:\s*[#@][^\s#@]+)+\s*$/u, ' ').replace(/#(?=\p{L})/gu, ' '))
  .replace(/^\P{L}*\([^()]*(?:rezept|recipe|рецепт|speicher|save)[^()]*\)\s+(?=\P{L}*\p{L})/iu, '').replace(/^\P{L}*\((\p{L}[^()]{2,})\)\s+/u, '$1 ') // „(Originales) Gulasch“
  .replace(/^\P{L}*(?:\d{1,2} ?(?:mal|x)|zweimal|dreimal|viermal) (?=\p{L}{4})/iu, '') // „3 Mal perfekter Plätzchenteig“
  .replace(/^(?:мо[йяеё]|мои|наш[аеи]?) (?:самы\p{L}+ )?(?:любим|фирменн|коронн)\p{L}+ (?:рецепт\p{L}* )?(?=\p{L}{3})/iu, '') // „Моё любимое тесто для пельменей“
  .replace(/^\P{L}*(?:[Mm]ein|[Uu]nser)e? ((?:\p{Ll}+(?:e|er|es|en) ){0,3}\p{Lu}[\p{L}-]{3,}(?: \p{Lu}[\p{L}-]+)?(?: (?:mit|aus|in|nach|auf|vom|à) [^.!?]{3,40})?)\P{L}*$/u, (all, name) => (DISH_TAG.test(name) ? name : all)) // „Mein russischer Zupfkuchen“
  .replace(/^(?:tag|day|день|teil|part|folge|episode) \d+(?: ?[/|] ?\d+)?\s*[:.–-]?\s*|^(?:[#№] ?\d{1,2}|\d{1,2}(?:\.\)|[.)]| ?[♥❤★☆►▶]))\s*(?=\p{L})/iu, '') // auch „1.) Blumenkohl-Snack“, „#1 Kürbissuppe“, „9♥Çiğköfte“
  .replace(/^(?:lust auf|hier (?:ist|kommt|kommen)|heute (?:gibt es|gibt[’']s|(?:koch|back|mach|zauber|bereit)e?n? (?:ich|wir)(?: (?:euch|uns|dir|mal|wieder|zusammen|gemeinsam|für euch))*)|сегодня (?:готовим|приготовим|у (?:нас|меня))(?: на (?:обед|ужин|завтрак))?|so (?:machst|macht|gelingt|gelingen|kochst|kocht|backst|backt|bäckt) (?:du|dir|man|ihr|euch))\s+(?:(?:den |die |das |eine?n? )(?=\p{L})|(?=\p{L}))/iu, (all) => (/ die $/i.test(all) ? 'die ' : ''))
  .replace(/^die (\p{Ll}+e)n (?=(?:\p{L}+ )*\p{Lu})/u, '$1 ').replace(/^die (?=\p{L})/u, '') // „heute gibt es die viralen Frikadellen“ → „virale Frikadellen“
  .replace(/^(?:(?:eine?n?|die|ne) )?(?:(?:große|kleine|riesige|ordentliche|gute|extra|doppelte|fette)n? )?(?:portion|ladung|runde)n? (?:von |voll |mit )?(?=\p{Lu}\p{L}{3})/iu, '')
  .replace(/^(?:come )?(?:making|make|let['’]s make|cooking|baking|trying) (?!it |this |sure |that |me )(?:(?:an?|some|the|my|homemade) )*(?=\p{L}{3})/iu, '').replace(/(\p{L}{3}) with me(?: for \p{L}+)?$/iu, '$1').replace(/(\p{L}{3})(?: for (?:dinner|lunch|breakfast|brunch))?(?: tonight| today)$/iu, '$1')
  .replace(/^(?:das |the |mein |unser |ein )?(?:\p{L}+ (?:und |and )?){0,3}(?:rezept für|recipe for)\s+(?:den |die |das |the |eine?n? )?/iu, '')
  .replace(/(\p{L}{4}) (?:so )?wie (?:ich|wir) (?:sie|es|ihn|das|die) (?:mach|mag|lieb|ess|back|koch)\p{L}*\P{L}*$/iu, '$1') // „Dubai Schokolade wie ich sie mach“
  .replace(/^(?:(?:m|d|s)?eine? )?(?:variante|version|abwandlung) (?:vom|von|des|der|eines|einer) (?:\p{Ll}+e[nrs] )*(?=\p{Lu}\p{L}{4})/iu, '') // „Variante vom gehypten Kartoffelsalat“
  .replace(/^рецепт\s+(?=[«„"])/iu, '').replace(/^(?:например|z\. ?b\.|zum beispiel|for example),? /iu, '')
  .replace(/^(?:очень|самы[йе]|невероятно|безумно) (?:(?:вкусн|прост|л[её]гк|нежн|сочн|ароматн|быстр|пышн|полезн|красив|мягк|хрустящ)\p{L}+,? (?:и )?){1,3}(?:в приготовлении )?(?=\p{L}{4})/iu, '') // „Очень вкусные и лёгкие сырники с изюмом“
  .replace(/\s+nach (?:\p{L}+ )?\p{L}+s (?:\p{L}+-?)?rezept$/iu, '') // „Nusskuchen nach Omas Rezept“
  .replace(/,\s+(?:которы\p{L}+|очень|der|die|das|den|that|which)\s.*$/iu, (all, at) => (at >= 6 ? '' : all)) // „Nudelauflauf, der immer gelingt“
  .replace(/\s+(?:rezept|recipe) (?:der welt|aller zeiten|ever)$/iu, '')
  .replace(/(\p{Ll}{3})- (?=\p{Lu}\p{Ll}{3})/gu, '$1-') // „Blätterteig- Flammkuchen“
  .replace(/^(?:(?:[Ee]infach|[Ss]chnell|[Ss]aftig|[Ll]ecker|[Gg]esund|[Cc]remig|[Ff]luffig|[Kk]nusprig), ){1,3}(?:und )?(?=\p{Lu}\p{L}{4})/u, '') // „Einfach, Saftig, Karottenkuchen“
  .replace(/^(?:hier )?(?:das|die|der) (?:aller)?(?:beste|einfachste|leckerste|schnellste)[nrs]? (?:und \p{L}+ste[nrs]? )?(?=\p{Lu}\p{L}{3})(?!.*(?:der welt|aller zeiten))/iu, '')
  .replace(/^((?:.*\s)?(?:\p{Lu}|\d)[^\s]*|.*[а-яё])\s+(?:rezept|recipe|ricetta|tarifi|recette|receta|рецепт(?: с фото)?)$/iu, (all, name) => (/(?:^|\s)[\p{Lu}\d][^\s]*$|[а-яё]$/u.test(name) ? name : all))
  .replace(/\s+(?:на|on|bei|auf|von)\s+[^\s]+\.\p{L}{2,4}$/iu, '')
  .replace(/\s+(?:mit|und|oder|von|with|and|or|by|с|и|или|от)$/iu, '') // „… and Potatoes with @firma“
  .replace(/\s*\((?:[^()]*(?:описани|beschreibung|description|caption)[^()]*)\)?\s*/giu, ' ')
  .replace(/\s*\((?:serves|makes|für|for|ergibt|на)?\s*(?:(?:ca|etwa|about|около)\.? ?)?\d+(?:[-–]\d+)?(?: ?\p{L}+\.?)?\)$/iu, '')
  .replace(/(\p{L}{3})\s+(?:für|for|на|для) (?:ca\.? ?|etwa )?\d+(?: ?[-–] ?\d+)? (?:person|portion|people|serving|leute|stück|stk|pieces?|порци|персон|человек|шт)\p{L}*\.?$/iu, '$1') // „Pfannkuchen für 4 Personen“
  .replace(/^[^\p{L}\p{N}«„]+|[^\p{L}\p{N}%)»“]+$/gu, '').replace(/^([^"]*[^"\d])?"([^"]*)$/u, '$1"$2"'); // „Салат "Сугроб"“
// „Pizzateig: 500g Mehl, 300ml Wasser, …“: Gibt es keinen Namen, aber nur eine Gruppe, heißt das Rezept so
// „Dubai Schokolade:“ sagt es auch, wenn das Wort in den Zutaten oder Tags vorkommt
const onlyGroup = (lines, known) => {
  const [one, ...more] = new Set(lines.filter((l) => l.kind === 'ingr').map((l) => l.group));
  return one && !more.length && (DISH_TAG.test(one) || COMPONENT.test(one) || (words(one) > 1 && words(one) < 6 && known(one))) && !PART.test(one) && !PURE_PART.test(one) && !NO_NAME.test(one) ? one : '';
};
export function titleIn(src) {
  const first = src.lines.findIndex((l) => l.kind === 'ingr');
  // „# Tomatennudeln“ ganz oben, kopiert aus Notizen oder von einer KI
  const upper = src.facts?.title ? [] : src.lines.slice(0, Math.max(0, first)).filter((l) => l.kind === 'head' && /^## /.test(l.text));
  const crown = upper.length && !headingOf(upper[0].text)?.sec && !PART.test(bare(upper[0].text.slice(3))) && !COMPONENT.test(bare(upper[0].text)) ? upper[0].text.slice(3) : '';
  const forTin = (l) => { const [, dish] = l.text.match(/^\P{L}*(\p{Lu}[\p{L} -]{4,40}?) (?:für|in|for|для) (?:eine?[nr]? )?(?:ca\.? ?)?\d[^.!?]*[.!]?$/u) || []; return dish && DISH_TAG.test(dish) && tinOf(l.text) ? { ...l, text: dish } : l; }; // „Käsekuchen für 18 bis 20 cm Backform“
  const top = src.facts?.title ? [] : src.lines.slice(0, first < 0 ? 5 : first).map(forTin).filter((l) => !/^(?:head|step)$/.test(l.kind) && !tinOf(l.text) && !FOR_N.test(bare(l.text)) && !META.test(bare(l.text)) && !YIELD.test(l.text) && !NO_TITLE_LINE.test(l.text));
  const tags = (src.tags || src.lines.flatMap((l) => l.text.match(HASHTAG) || []).map((x) => x.slice(1))).filter((x) => !/(?:buch|bücher|books?|книг\p{L}?)$/iu.test(x));
  const about = fold([...tags, ...src.lines.filter((l) => l.kind === 'ingr').map((l) => l.item?.name || l.text)].join(' '));
  const known = (s) => (fold(s).match(/\p{L}{4,}/gu) || []).some((w) => !MEAL.test(w) && about.includes(w.slice(0, 6)));
  const rate = (raw, order, base = 0) => {
    // „kochblog.de/zitronen-haehnchen-rezept“: Der Name steht in der Adresse
    const slug = raw.match(/^\P{L}*[\p{L}\d-]+\.[a-z]{2,4}(?:\/(?:[^\s/]+\/)*([\p{L}\d]+(?:-[\p{L}\d]+)+))?\/?\s*$/iu);
    if (slug && !slug[1]) return null;
    const name = nameOf(slug ? slug[1].replace(/-/g, ' ') : raw);
    const n = words(name);
    if (!n || /^\s*@/.test(raw) || (n === 1 && COMPONENT.test(name) && name.length < 9) || name.split(' ').every((w) => SMALL_WORDS.test(w)) || OPEN_END.test(name) || NOT_A_DISH.test(raw) || name.length < 3 || NO_NAME.test(name) || (TIMED.test(name) && isAction(name)) || /https?:|www\./i.test(name)) return null;
    return { name, points: base + (known(name) ? 2 : 0) - (CHATTY.test(name) ? 3 : 0) - (name.length > 70 ? 1.5 : 0) - (n < 2 && !known(name) ? (name.length > 7 ? 0.2 : 1) : 0) - (EMPTY_WORDS.test(fold(name)) ? 2 : 0) - (/\p{Ll}rezept$/u.test(name) ? 1.5 : 0) - (/^(?:ganz |und |oder )?(?:ohne|mit|für|aus|with|without|for|and|or|но|и|без|для) /iu.test(name) ? 3 : 0) - order * 0.25 };
  };
  const parts = src.facts?.title ? src.facts.title.split(TITLE_SPLIT).map((x, i) => rate(x, i)) : crown ? [rate(crown, 0, 2)] : [];
  // „Куриные ножки 🍗 в тыкве“: Das Bild steht mitten im Namen
  const whole = (s) => s.replace(MANY_AT_END, '').replace(/^(\P{L}*\p{Lu}[\p{L}-]+) [–-] (Torte|Kuchen|Salat|Suppe|Auflauf|Pfanne|Creme|Dessert|Muffins|Kekse|Schnitten|Eis|Brot|Pizza|Burger)(?=\P{L}*$)/u, '$1-$2').replace(EMOJI_INSIDE, '$1 ').replace(/^(\P{L}*)(\p{Lu}\p{L}+(?: [–-] \p{Lu}\p{L}+){1,3})(?=\s*(?:\([^()]*\))?\P{L}*$)/u, (all, a, b) => (DISH_TAG.test(b) && !DISH_TAG.test(b.split(/ [–-] /)[0]) ? a + b.replace(/ [–-] /g, '-') : all));
  top.forEach((l, i) => {
    whole(l.text).split(TITLE_SPLIT).forEach((x, k) => { const r = rate(x, i + k * 0.5); if (r && (l.kind !== 'noise' || r.points > 1 || (!i && k && r.points > -0.6 && !/[#@]|\d/.test(x)))) parts.push(r); }); // auch „208g Eiweiß - OFENREIS“
    // „Dann teste diesen Raw Cake, denn …“
    // „Чтобы приготовить фрикадельки в супе, вам понадобятся …“, „To make fluffy pancakes you need …“
    const aim = l.text.match(/^\P{L}*(?:чтобы приготовить|для приготовления|to make|um) (\p{L}[^,.!?:]{4,60}?)(?:,| you(?:['’]ll)? need| (?:вам |нам )?понадоб\p{L}+| zu (?:machen|kochen|backen)| zuzubereiten)/iu);
    if (aim && words(aim[1]) <= 7) parts.push(rate(aim[1], i, -0.5));
    // „В этом видео мы будем готовить мясной пирог“
    const cooks = l.text.match(/(?:будем|буду|давайте|сегодня|хочу|покажу,? как)(?: \p{L}+)? (?:готовить|приготовить|печь|испечь|варить|приготовим|готовим|печ[её]м|испеч[её]м|готовлю|пеку) (?:с вами |вместе |вам )?(\p{L}[^.!?,:;()]{5,50}?)(?=\s*(?:[.!?,:;(]|$))/iu);
    if (cooks && words(cooks[1]) <= 6) parts.push(rate(cooks[1], i, -0.5));
    const day = l.text.match(rx(`(?:^|[^\\p{L}])(?:Tag|Teil|Folge|Episode|Day|Part|Рецепт|День|Часть|Выпуск) ?(?:Nr\\.? ?|#|№ ?)?\\d{1,3} ?(?:[:|–—-]|(?=\\P{L}*${EMOJI})) ?\\P{L}*(\\p{L}.{4,70}?)(?=$|[.!?|]|\\s[–—-]\\s|\\s*${EMOJI})`, 'iu'));
    if (day && words(day[1]) <= 9) parts.push(rate(day[1], i, 1)); // „Cheeseburger Woche 🍔 Tag 3: Cheeseburger Nudelauflauf“
    const m = l.text.match(/(?:^|[^\p{L}])(?:[Dd]iese[nmrs]?|this|these)\s+(?:super |sehr |so |einfach |(?:\p{Ll}+e[nmrs]? )){0,3}(\p{Lu}[\p{L}'’-]*(?:\s+(?:(?:mit|with|in|aus) )?\p{Lu}[\p{L}'’-]*)*)/u);
    if (m) { const r = rate(m[1], i, -0.5); if (r) parts.push({ ...r, told: words(r.name) > 1 }); }
    const caps = l.text.match(/(?:^|[^\p{L}])(?:this|these|my|our) (?:\p{Ll}+,? ){1,4}((?:\p{Lu}[\p{L}'’-]+ ){1,5}\p{Lu}[\p{L}'’-]+)/u);
    if (caps) { const r = rate(caps[1], i, -0.25); if (r) parts.push({ ...r, told: true }); } // „this deliciously simple One Pan Dumpling Dinner“
    // „These crispy gochujang smash potatoes will …“, „share my balsamic tofu with chickpeas because …“
    const en = l.text.match(/(?:^|[^\p{L}])(?:this|these) ((?:[\p{L}'’-]+,? (?:& |and )?){1,8}?)(?:is|are|was|were|will|makes?|has|have|comes?|tastes?|takes?)(?!\p{L})/iu) || l.text.match(/(?:^|[^\p{L}])(?:share|sharing|shared) (?:with you )?(?:my|this|these|our) ([^.!?,#@]{6,60}?) (?:because|recipe|with you)(?!\p{L})/iu);
    const dish = en && en[1].trim().replace(/ (?:recipe|dish)$/i, '');
    if (dish && (words(dish) > 2 || (words(dish) > 1 && (known(dish) || DISH_TAG.test(dish))))) parts.push(rate(dish, i, known(dish) ? -0.75 : DISH_TAG.test(dish) ? 0.75 : -0.9));
    // „рецепт постного пирога, просьбами о котором …“
    const ru = l.text.match(/(?:^|[^\p{L}])(рецепт (?:\p{L}+(?:ого|его|ой|ей|ых|их) ){1,3}\p{L}+)(?=[,.!?…(]|$)/iu);
    if (ru) parts.push(rate(ru[1], i, 0.25));
    // „Save this Chicken Katsu Meal Prep recipe to make for later“ steht auch unter dem Rezept, siehe unten
    // „Ich liebe saç Börek, das ein sehr bekanntes …“
    const love = l.text.match(/^\P{L}*(?:ich|wir) (?:liebe|lieben|mag|mögen) (?:(?:den|die|das|diese[nsr]?|mein\p{L}*|unser\p{L}*) )?(\p{L}[^,.!?:;()]{3,40}?)(?=[,.!?]| (?:weil|denn|und ich)(?!\p{L}))/iu);
    if (love && /\p{Lu}/u.test(love[1])) parts.push(rate(love[1], i, -0.5));
    // „Den perfekten Cheesecake findet ihr in meinem Backbuch“
    const found = l.text.match(/^\P{L}*(?:Den|Die|Das) (?:\p{Ll}+e[nrs]? ){0,3}(\p{Lu}[\p{L}-]{3,}(?: \p{Lu}[\p{L}-]{3,})?) (?:findest|findet|gibt es|bekommst|bekommt)(?!\p{L})/u);
    if (found && DISH_TAG.test(found[1])) parts.push(rate(found[1], i, 0.5));
    // „Auf Wunsch meiner Kleinsten gab’s heute Linseneintopf“
    const had = l.text.match(/(?:^|[^\p{L}])(?:g[ia]bt?[’'`]?s|g[ia]bt? es)(?: (?:heute|gestern|bei uns|mal|wieder|endlich|zum \p{Lu}\p{L}+|\p{Ll}+e[nmrs]?)){1,4} (\p{Lu}[\p{L}'’-]*(?:\s+(?:(?:mit|in|aus) )?\p{Lu}[\p{L}'’-]*)*)/u);
    if (had) parts.push(rate(had[1], i, -0.5));
    // „Kartoffeln garen mit dem Thermomix ist super einfach“
    const is = l.text.match(/^\P{L}*(\p{L}.{5,60}?) (?:ist|sind|schmeckt|schmecken|gelingt|gelingen|is|are|это)(?!\p{L})/u);
    if (is && known(is[1]) && !/\?\P{L}*$/u.test(l.text)) parts.push(rate(is[1].replace(/^(?:Dieser|Diese|Dieses|This|These) /, ''), i, -1.5));
  });
  // „Hallo Schatz, für den Zwiebelkuchen brauchst du 500 g Mehl, …“
  if (!src.facts?.title) src.lines.slice(0, Math.max(first + 1, 5)).forEach((l, i) => {
    const m = l.text.match(/(?:^|[^\p{L}])[Ff]ür (?:de[nr]|die|das|eine?n?|(?:m|d|s)eine?n?|unser[en]*|diese[nrs]?) (\p{Lu}[^,.!?:;\d]{3,40}?) (?:brauch|benötig|nimm|nehm)/u);
    if (m && !COMPONENT.test(m[1])) parts.push(rate(m[1], i, 0.5));
  });
  // „Das Rezept findest du unter „Pasta mit Lachs-Sahne-Sauce““
  if (!src.facts?.title) src.lines.forEach((l) => { const m = RECIPE_WORD.test(l.text) && !/buch|book|playlist|weitere|serie|книг/iu.test(l.text) && l.text.match(/[„“"«](\p{Lu}[^„“”"«»]{5,60})[“”"»]/u); if (m && words(m[1]) > 1) parts.push(rate(m[1], 0, parts.some((p) => p && p.points >= 1.75 && p.name.split(/[\s-]+/).some((w) => DISH_TAG.test(w))) ? -0.5 : 1)); });
  if (!src.facts?.title) src.lines.forEach((l) => { const m = l.text.match(/(?:[Ss]ave|[Tt]ry|[Mm]ake) (?:this|these|my) (\p{Lu}[^.!?,#@]{3,60}?) recipes?(?!\p{L})/u); if (m) parts.push(rate(m[1], 0, 0.5)); });
  const text0 = src.facts?.title ? '' : top.map((l) => l.text.replace(/[#@]\S+/g, ' ')).join(' \n ');
  const listed = fold(src.lines.filter((l) => l.kind === 'ingr').map((l) => l.item?.name || l.text).join(' '));
  if (text0) tags.filter((x) => x.length >= 8 && x.length <= 40 && !/\d|_/.test(x) && !MEAL.test(fold(x))).forEach((x) => {
    const m = text0.match(rx(`(?:^|[^\\p{L}])(${[...x].join('[ -]?')})(?!\\p{L})`, 'iu'));
    if (m && /[ -]/.test(m[1]) && (DISH_TAG.test(m[1]) || (fold(m[1]).match(/\p{L}{5,}/gu) || []).some((w) => listed.includes(w.slice(0, 5))))) {
      const longer = parts.filter((p) => p && p.name.length <= 70 && !CHATTY.test(p.name) && fold(p.name).includes(fold(m[1])));
      if (longer.length) longer.forEach((p) => { p.points += 0.5; }); else parts.push(rate(m[1], 0, 0.5));
    }
  });
  // „Wir lieben Kartoffeln!“ und „Diese Fächerkartoffeln sind …“: Der genauere Name gilt
  parts.forEach((p) => {
    const q = p && words(p.name) === 1 && parts.find((x) => x && x !== p && words(x.name) < 4 && !CHATTY.test(x.name) && x.name.length > p.name.length + 2 && fold(x.name).endsWith(fold(p.name)));
    if (q) { q.points = Math.max(q.points, p.points); p.points -= 2; }
  });
  const best = parts.filter((x) => x && x.points > -1.2).sort((a, b) => b.points - a.points)[0];
  // „#Hühnerfrikassee“, wenn das Wort auch im Text darüber steht, sonst „#nudelauflauf“
  const above = fold(top.map((l) => l.text.replace(/[#@]\S+/g, ' ')).join(' '));
  const longest = (list) => list.sort((a, b) => b.length - a.length)[0];
  const inside = top.map((l) => (l.kind === 'text' ? dishInside(l.text) : '')).find(Boolean); // „Habt ihr schon meine leckeren Hackfleisch Rouladen gekostet?“
  const spoken = (x) => src.lines.filter((l) => tongue(l.text) === x).length;
  const english = spoken('en') > spoken('de');
  // „#мяснойрулет #мяснойпирог #мяснойпирогстыквой“: Was in den anderen wiederkommt, ist gemeint
  const common = (list) => { const often = (x) => tags.filter((y) => y.length > x.length && (x.length > 5 && /[а-яё]/iu.test(x) ? fold(y).includes(fold(x)) : fold(y).startsWith(fold(x)))).length; const own = list.filter((x) => !ONLY_KIND.test(x)); return own.sort((a, b) => often(b) - often(a) || b.length - a.length)[0] || longest(list); };
  const tag = longest(tags.filter((x) => x.length >= 7 && !MEAL.test(fold(x)) && rx(`(?:^|[^\\p{L}])${fold(x)}(?!\\p{L})`, 'u').test(above)))
    || common(tags.filter((x) => DISH_TAG.test(x) && !NO_NAME.test(x)))?.replace(/_/g, ' ').replace(english ? /^(\p{L}{4,})(cookies?|cakes?|bread|salad|soup|pie|bowls?|pancakes?|muffins?|pasta|noodles|rolls?|bars|tacos?|sandwich)$/iu : /^$/, '$1 $2').replace(/^(\p{L}{3,}(?:ый|ий|ой|ая|яя|ое|ее|ые|ие))(\p{L}{4,})$/iu, '$1 $2');
  const told = tag && ONLY_KIND.test(tag) && !(best?.points > 0) && parts.filter((x) => x?.told && x.points > -1).sort((a, b) => b.points - a.points)[0];
  const text = told?.name || (best && (best.points > 0 || !tag || (best.points > -0.6 && words(best.name) <= 6 && !CHATTY.test(best.name) && fold(best.name).includes(fold(tag).slice(-5))) || (best.name.length > tag.length && fold(best.name).endsWith(fold(tag)))) && best.name) || (tag && !DISH_TAG.test(tag) && inside && fold(inside).includes(fold(tag)) ? inside : tag) || src.facts?.title || top.find((l) => l.kind === 'text' && !NOT_A_DISH.test(l.text) && !NO_NAME.test(nameOf(l.text)) && l.text.split(TITLE_SPLIT).some((x) => words(x) && !NO_NAME.test(nameOf(x))) && words(l.text) > 1 && words(l.text) <= 9 && !CHATTY.test(l.text) && !EMPTY_WORDS.test(fold(nameOf(l.text))) && !/[:?]\P{L}*$/u.test(l.text) && !(TIMED.test(l.text) && isAction(l.text)))?.text || inside || onlyGroup(src.lines, known);
  // „Dubai Schokolade:“ über der Liste sagt mehr als „#schokolade“ darunter
  const [group, ...more] = new Set(src.lines.filter((l) => l.kind === 'ingr').map((l) => l.group));
  const full = text && group && !more.length && words(text) === 1 && group.length > text.length + 2 && words(group) <= 5 && !PART.test(group) && fold(group).endsWith(` ${fold(text)}`) ? group : text;
  return shorten(capital(calmCaps((tidy(full.replace(/#\S+/g, '')) || full.replace(/#/g, '')).replace(/[^\p{L}\p{N})!?.%»“”"’]+$/u, ''))), 80);
}

// Steht im Text kein Name, sagen die wichtigsten Zutaten, worum es geht. Salz, Öl und Mehl sagen es nicht
const PLAIN_FOOD = rx(/^(?:eier|ei|eigelb|eiweiß|milch|\p{L}*sahne|butter|\p{L}*joghurt|quark|vanille\p{L}*|backpulver|natron|\p{L}*hefe|\p{L}*stärke|zitronen?|limetten?|\p{L}*mehl|eggs?|egg yolks?|milk|cream|yogh?urt|baking (?:powder|soda)|yeast|corn ?starch|vanilla.*|lemons?|яйц\p{L}+|молоко|сливки|сметана|творог|разрыхлитель|дрожжи|крахмал|ванил\p{L}+|лимон|лук(?: репчатый)?|репчатый лук|яйця|вершки|розпушувач|дріжджі|optional.*|toppings?|deko|z\. ?b\..*)$/iu);
// Womit ein Gericht heißt, wenn im Text kein Name steht: erst die Grundlage (Nudeln, Reispapier), dann Fleisch oder Fisch, dann Käse,
// Gemüse und Obst. Je Muster: deutsch, englisch, russisch, dazu die Form nach „mit“, wenn sie anders ist
const FOOD_NAMES = [
  ['base', 'reispapier|rice paper|рисов\\p{L}+ бумаг', 'Reispapier', 'Rice paper', 'Рисовая бумага'],
  ['base', 'gnocchi|ньокки', 'Gnocchi', 'Gnocchi', 'Ньокки'],
  ['base', 'lasagne|lasagna|лазан', 'Lasagne', 'Lasagna', 'Лазанья'],
  ['base', 'süßkartoffel|sweet potato|батат', 'Süßkartoffeln', 'Sweet potatoes', 'Батат'],
  ['base', '(?!kartoffel(?:stärke|mehl))kartoffel|potato(?! ?starch)|картоф|картопл', 'Kartoffeln', 'Potatoes', 'Картофель'],
  ['base', '\\p{L}*nudel|pasta|spa(?:gh|g)etti|penne|fusilli|tagliatelle|linguine|makkaroni|macaroni|rigatoni|orzo|spätzle|noodle|макарон|паста(?! чили)|спагетти|лапша', 'Nudeln', 'Pasta', 'Паста'],
  ['base', 'couscous|кускус', 'Couscous', 'Couscous', 'Кускус'], ['base', 'bulgur|булгур', 'Bulgur', 'Bulgur', 'Булгур'], ['base', 'quinoa|киноа', 'Quinoa', 'Quinoa', 'Киноа'],
  ['base', 'wraps?|tortillas?|лаваш|тортиль', 'Wraps', 'Wraps', 'Лаваш'],
  ['base', 'blätterteig|puff pastry|сло[её]н\\p{L}+ тест', 'Blätterteig', 'Puff pastry', 'Слоёное тесто'],
  ['base', 'pizzateig|pizza dough|тест\\p{L} для пиццы', 'Pizza', 'Pizza', 'Пицца'],
  ['base', '(?:\\p{L}+-?)?reis(?!\\p{L})|rice(?! (?:paper|noodle|vinegar|flour))|рис(?!\\p{L})', 'Reis', 'Rice', 'Рис'],
  ['base', '(?:\\p{L}+ )?linsen|lentils?|чечевиц', 'Linsen', 'Lentils', 'Чечевица'],
  ['base', 'haferflocken|(?:rolled )?oats|овсян', 'Haferflocken', 'Oats', 'Овсянка'],
  ['base', 'toast(?:brot)?(?!\\p{L})|brötchen|ciabatta|baguette|\\p{L}*brot(?!\\p{L})|bread(?! ?crumb)|buns?(?!\\p{L})|хлеб|батон', 'Brot', 'Bread', 'Хлеб'],
  ['meat', '\\p{L}*hähnchen|hühn|huhn|chicken|кури[цн]|курк|куря', 'Hähnchen', 'chicken', 'курицей'], ['meat', '\\p{L}*pute|truthahn|turkey|индейк|індич', 'Pute', 'turkey', 'индейкой'],
  ['meat', '\\p{L}*hack(?:fleisch)?(?!\\p{L})|gehacktes|mett(?!\\p{L})|ground (?:beef|pork|meat|turkey)|mince|фарш', 'Hackfleisch', 'ground meat', 'фаршем'],
  ['meat', 'rind|beef|steak|говядин|яловичин', 'Rindfleisch', 'beef', 'говядиной'], ['meat', 'schwein|pork|свинин', 'Schweinefleisch', 'pork', 'свининой'],
  ['meat', 'lamm|lamb|mutton|баранин|ягн[её]н', 'Lamm', 'lamb', 'бараниной'], ['meat', 'ente(?:n(?!fett|schmalz)\\p{L}+)?(?!\\p{L})|duck|утк[аиу]|утин', 'Ente', 'duck', 'уткой'], ['meat', '\\p{L}*gans(?!\\p{L})|gänse(?:brust|keule)|goose|гус[ья]', 'Gans', 'goose', 'гусем'],
  ['meat', 'lachs|salmon|лосос|с[её]мг|форел', 'Lachs', 'salmon', 'лососем'], ['meat', 'thunfisch|tuna|тун(?:ец|ц)', 'Thunfisch', 'tuna', 'тунцом'],
  ['meat', 'garnele|shrimp|prawn|кревет', 'Garnelen', 'shrimp', 'креветками'], ['meat', '\\p{L}*fisch(?:filet)?|kabeljau|fish(?! sauce)|cod(?!\\p{L})|рыб|треск', 'Fisch', 'fish', 'рыбой'],
  ['meat', 'tofu|тофу', 'Tofu', 'tofu', 'тофу'], ['meat', 'speck|bacon|бекон', 'Speck', 'bacon', 'беконом'], ['meat', '\\p{L}*schinken|ham(?!\\p{L})|ветчин|шинк', 'Schinken', 'ham', 'ветчиной'], ['meat', '\\p{L}*wurst|würstchen|sausage|chorizo|колбас|сосис', 'Wurst', 'sausage', 'колбасой'],
  ['more', 'mozzarella|моц+арел', 'Mozzarella', 'mozzarella', 'моцареллой'], ['more', 'feta|фет[аыу]', 'Feta', 'feta', 'фетой'], ['more', 'halloumi', 'Halloumi', 'halloumi', 'халуми'],
  ['more', 'spinat|spinach|шпинат', 'Spinat', 'spinach', 'шпинатом'], ['more', 'brok?koli|broccoli|брокк?ол', 'Brokkoli', 'broccoli', 'брокколи'], ['more', 'zucchini|courgette|каб[ао]ч', 'Zucchini', 'zucchini', 'кабачком'],
  ['more', 'aubergine|eggplant|баклажан', 'Aubergine', 'eggplant', 'баклажаном'], ['more', 'champignon|\\p{L}*pilze|mushroom|гриб|шампиньон', 'Pilzen', 'mushrooms', 'грибами'],
  ['more', '\\p{L}*kürbis(?!kern)|pumpkin(?! seed)|butternut|тыкв|гарбуз', 'Kürbis', 'pumpkin', 'тыквой'], ['more', 'blumenkohl|cauliflower|цветн\\p{L}+ капуст', 'Blumenkohl', 'cauliflower', 'цветной капустой'],
  ['more', '(?:weiß|rot|spitz|wirsing)?kohl(?!\\p{L})|cabbage|капуст', 'Kohl', 'cabbage', 'капустой'], ['more', 'karotte|möhre|carrot|морк[ов]', 'Karotten', 'carrots', 'морковью'],
  ['more', '(?:spitz|rote |gelbe |grüne )?paprika(?!pulver| ?(?:edels|rosen|-|\\())(?!\\p{L})|bell peppers?|болгарск', 'Paprika', 'bell pepper', 'сладким перцем'], ['more', '\\p{L}*tomate(?!nmark|nketchup)|tomato(?!e?s? ?paste)|помидор|томат(?!\\p{L}+ паст)', 'Tomaten', 'tomatoes', 'помидорами'],
  ['more', 'kichererbse|chickpea|нут(?!\\p{L})', 'Kichererbsen', 'chickpeas', 'нутом'], ['more', '\\p{L}*bohnen|beans|фасол', 'Bohnen', 'beans', 'фасолью'], ['more', 'avocado|авокадо', 'Avocado', 'avocado', 'авокадо'],
  ['more', '\\p{L}*äpfel|apfel(?!\\p{L}*essig)|apples?(?! cider)|яблок', 'Äpfeln', 'apples', 'яблоками'], ['more', 'banane|banana|банан', 'Bananen', 'banana', 'бананом'],
  ['more', 'erdbeer|strawberr|клубник', 'Erdbeeren', 'strawberries', 'клубникой'], ['more', 'himbeer|raspberr|малин', 'Himbeeren', 'raspberries', 'малиной'], ['more', 'heidelbeer|blaubeer|blueberr|голубик|черник', 'Blaubeeren', 'blueberries', 'черникой'], ['more', '\\p{L}*kirsch|cherr(?!y tom)|вишн', 'Kirschen', 'cherries', 'вишней'],
  ['more', 'erdnuss(?:butter|mus)|peanut butter|арахисов\\p{L}+ паст', 'Erdnussbutter', 'peanut butter', 'арахисовой пастой'], ['more', 'erdnuss(?!öl)|peanut(?! oil)|арахис', 'Erdnüssen', 'peanuts', 'арахисом'], ['more', 'mandel|almond|миндал', 'Mandeln', 'almonds', 'миндалём'], ['more', '\\p{L}*nüsse|walnuss|haselnuss|walnut|hazelnut|орех', 'Nüssen', 'nuts', 'орехами'], ['more', 'kokos(?!öl)|coconut(?! ?oil)|кокос', 'Kokos', 'coconut', 'кокосом'],
  ['more', '\\p{L}*schoko\\p{L}*|kakao|chocolate|cocoa|шоколад|какао', 'Schokolade', 'chocolate', 'шоколадом'], ['more', 'frischkäse|cream cheese|сливочн\\p{L}+ сыр', 'Frischkäse', 'cream cheese', 'сливочным сыром'],
  ['more', '\\p{L}*käse|gouda|cheddar|cheese|сыр(?!\\p{L}*(?:ник))', 'Käse', 'cheese', 'сыром'], ['more', '(?:mager)?quark|skyr|творо[гж]|сир(?!\\p{L})', 'Quark', 'quark', 'творогом'],
];
const TITLE_CASE = { Pilzen: 'Pilze', Äpfeln: 'Äpfel', Nüssen: 'Nüsse', Erdnüssen: 'Erdnüsse' };
const RU_ALONE = { курицей: 'Курица', индейкой: 'Индейка', фаршем: 'Фарш', говядиной: 'Говядина', свининой: 'Свинина', бараниной: 'Баранина', уткой: 'Утка', гусем: 'Гусь', лососем: 'Лосось', тунцом: 'Тунец', креветками: 'Креветки', рыбой: 'Рыба' };
let foodNames = null;
// „Reispapier mit Hähnchen und Mozzarella“. '' = keine der Zutaten sagt, was für ein Gericht es ist
export function nameByFood(ingredients, lang = 'de', steps = []) {
  foodNames ||= FOOD_NAMES.map(([role, source, ...names]) => ({ role, re: rx(`(?:^|[^\\p{L}])(?:${source})`, 'iu'), names }));
  if (lang === 'pl' || lang === 'tr') return ''; // dafür gibt es hier keine Namen
  const at = { en: 1, ru: 2 }[lang] || 0;
  const found = new Map();
  ingredients.forEach((i) => {
    const hit = !/^(?:EL|TL|tbsp|tsp|ст\. л\.|ч\. л\.)$/i.test(i.unit || '') && foodNames.find((x) => x.re.test(i.name));
    if (hit && !found.has(hit)) found.set(hit, i);
  });
  const by = (role) => [...found.keys()].filter((x) => x.role === role);
  // „… then pull the cookies out“: Die Schritte nennen das Gericht manchmal selbst
  const list = fold(ingredients.map((i) => i.name).join(' '));
  const said = (steps.join(' ').match(/(?:^|[^\p{L}])\p{L}{4,}/gu) || []).map((w) => w.replace(/^\P{L}/u, '')).filter((w) => (/^\p{Lu}/u.test(w) || !/[äöüß]/i.test(w)) && DISH_TAG.test(w) && !COMPONENT.test(w) && !list.includes(fold(w)));
  const often = said.sort((a, b) => said.filter((x) => fold(x) === fold(b)).length - said.filter((x) => fold(x) === fold(a)).length)[0];
  const dish = often && said.filter((x) => fold(x) === fold(often)).length > 1 ? capital(often.toLowerCase()) : '';
  const [main, ...rest] = [...(dish ? [{ role: 'base', names: [dish, dish, dish] }] : []), ...by('base').slice(0, 1), ...by('meat').slice(0, 1), ...foodNames.filter((x) => x.role === 'more' && found.has(x))];
  if (!main || (!rest.length && main.role !== 'base')) return '';
  const alone = (x) => (lang === 'ru' ? RU_ALONE[x] || '' : capital(TITLE_CASE[x] || x));
  const first = alone(main.names[at]) || (lang === 'ru' && main.role === 'base' ? main.names[at] : '');
  if (!first) return '';
  const [mit, und] = [['mit', 'und'], ['with', 'and'], ['с', 'и']][at];
  const more = rest.slice(0, 2).map((x) => x.names[at]);
  return more.length ? `${first} ${mit} ${more.join(` ${und} `)}` : first;
}
export function mainFood(ingredients, most = 3) {
  const names = ingredients.filter((i) => i.name && !/^(?:EL|TL|tbsp|tsp|ст\. л\.|ч\. л\.)$/i.test(i.unit))
    .map((i) => i.name.replace(/ (?:oder|or|или|або) .*$/iu, '').replace(/^(?:\p{L}+(?:e|er|es|en) (?:und |, ?)?)+(?=\p{Lu}\p{L})/u, '')); // „Rote Spitzpaprika“ → „Spitzpaprika“
  return [...new Set(names)].filter((x) => x.length <= 30 && !PANTRY.test(x) && !PLAIN_FOOD.test(x)).slice(0, most);
}

// Eine Beschreibung ohne Zutatenliste: „600 g Mehl, 40 g Hefe und 330 g Wasser in den Mixtopf geben …“. Die Zutaten stehen dann in
// den Schritten. null, wenn dort kaum Mengen stehen
const CHUNK_END = rx(/[,;.:!?(]|\s(?:[–—-]|in|im|ins|auf|aus|mit|zu|zum|zur|dazu|und|sowie|oder|bei|bis|für|über|unter|nach|dann|alles|and|with|into|to|in|on|then|until|or|и|в|на|с|до|для)(?!\p{L})|\s(?=(?!chicken|frozen|golden)\p{Ll}+(?:en|eln|ern)(?!\p{L}))/u);
const COUNTS = rx(`(?:^| )(?:${COUNTABLE})$`, 'iu');
const runsOf = (list, key) => list.reduce((all, l) => { const last = all[all.length - 1]; if (last && key(last[0]) === key(l)) last.push(l); else all.push([l]); return all; }, []);
function fromSteps(src, lang) {
  const acts = src.lines.filter((l) => !l.loose && /^(?:text|step)$/.test(l.kind) && !CHAPTER.test(l.text) && (isAction(l.text) || TIMED.test(l.text)));
  if (acts.length < 2) return null;
  // Der ganze Absatz zählt, auch „1 Gurke & ½ rote Zwiebel“ mitten im Satz und „Zuerst das Hähnchen.“
  const paras = new Set(acts.map((l) => l.para));
  let from = acts[0].n; // „600 g chicken breast and cut into pieces“ gleich über der ersten Anweisung
  while (src.lines[from - 2]?.kind === 'text' && !src.lines[from - 2].loose && STARTS_WITH_NUM.test(bare(src.lines[from - 2].text))) from -= 1;
  const lines = src.lines.filter((l) => !l.loose && !/^(?:noise|head|tip)$/.test(l.kind) && !CHAPTER.test(l.text) && (paras.has(l.para) || (l.n >= from && l.n < acts[acts.length - 1].n)));
  const ingredients = [];
  lines.forEach((l) => splitAmounts(inner(l.text)).slice(1).forEach((x) => {
    const [first, ...rest] = x.split(' ');
    const at = rest.join(' ').search(CHUNK_END);
    const item = parseIngredient(at < 0 ? x : `${first} ${rest.join(' ').slice(0, at)}`);
    if (!item.amount || !item.name || words(item.name) > 4 || isAction(item.name) || (!item.unit && !/^\p{Lu}/u.test(item.name) && !COUNTS.test(item.name)) || /^(?:cm|mm)$/.test(item.unit)) return;
    const i = ingredientOf({ ...l, item }, lang);
    const same = ingredients.find((y) => y.name === i.name && y.unit === i.unit);
    if (same) same.amount += i.amount; else ingredients.push({ ...i, group: '' });
  }));
  if (ingredients.length < 3) return null;
  return { ingredients, steps: runsOf(lines, (l) => l.para).filter((list) => words(list.map((l) => l.text).join(' ')) >= 3).map(stepOf), tips: [] };
}

// Bei mehreren Rezepten in einer Vorlage: wie das Rezept über dieser Zutatenliste heißt. „## #1 Kürbissuppe mit Ingwer“,
// „2.) Käse-Stangen“, „Zutaten, Rosenkohl-Auflauf“. '' = steht nicht da
function dishAbove(src, block, sameAs = 0) {
  const at = src.lines.findIndex((l) => l.block === block && /^(?:head|ingr)$/.test(l.kind));
  const name = (text) => {
    const x = nameOf(text.replace(/^#+\s*(?=\D)/, '').split(TITLE_SPLIT).find((p) => /\p{L}{3}/u.test(p)) || '');
    const no = !words(x) || words(x) > (/^#+\s*[#№]?\d/.test(text) ? 10 : 7) || x.length < 4 || NO_NAME.test(x) || CHATTY.test(x) || /rezepte|recipes|рецепты/iu.test(x) || (words(x) < 3 && COMPONENT.test(x)) || isAction(x) || TIMED.test(x) || /\d|шеф|повар|(?:^|[\s-])(?:chef|koch|köchin)(?!\p{L})/iu.test(x);
    return no ? '' : capital(calmCaps(x));
  };
  const own = src.lines[at]?.text.match(/^\P{L}*(?:zutaten|ingredients|ингредиенты|інгредієнти),? (?:für (?:den |die |das )?|for (?:the )?|для )?([^:]{4,60}):?$/iu);
  if (own && name(own[1])) return name(own[1]);
  const top = src.lines.findIndex((l) => l.block === block && l.kind === 'ingr' && l.must);
  const over = !sameAs && src.lines[top - 1];
  if (over && !over.loose && !PART.test(over.text) && !headingOf(over.text)?.sec) {
    const [, dish] = over.kind === 'text' ? bare(over.text).match(DISH_FOR) || [] : [0, over.kind === 'head' ? over.group : ''];
    if (dish && name(dish)) return name(dish);
  }
  if (sameAs) { // „KOKOS CURRY SUPPE 🍜“ steht über der deutschen Fassung, davor endet die englische
    const end = src.lines.filter((l, i) => i < at && l.must && l.block === sameAs).pop()?.n || 0;
    const first = src.lines.slice(end, at).filter((l) => !l.loose && /^(?:text|step|noise)$/.test(l.kind) && !NOT_A_DISH.test(l.text) && !NO_TITLE_LINE.test(l.text)).slice(0, 2);
    return first.map((l) => name(l.text)).find((x) => words(x) > 1 || DISH_TAG.test(x)) || '';
  }
  const above = src.lines.slice(Math.max(0, at - 16), Math.max(0, at)).reverse().filter((l) => !headingOf(l.text)?.sec && (l.loose ? /^## /.test(l.text) || (l.n === at && src.lines[at].para === l.para + 1 && /^\p{Lu}[^.!?:]+$/u.test(l.text)) : /^(?:text|head)$/.test(l.kind) && l.n >= at - 2));
  return above.map((l) => name(l.text)).find(Boolean) || '';
}

// „mit Öl benetzen (~2g)“, „einrollen und mit 1 Ei bestreichen“: eine Anweisung, in der eine Zutat steckt. Liefert die Zutat, sonst null
const WITH_IT = rx(`^(?:\\p{L}[^.:;\\d(]{3,60} (?:und|and|dann) )?(?:mit|with) (?:etwas |ein wenig |some )?((?:${NUM} ?(?:${UNIT})?\\.? )?\\p{L}[\\p{L}-]+(?: \\p{Lu}[\\p{L}-]+)?) (?!ge\\p{L}+(?:en|t)(?!\\p{L}))\\p{Ll}+(?:en|ern|eln)(?: ?\\(([^()]*\\d[^()]*)\\))?[.!]?$`, 'iu');
function doWith(text) {
  const [, food, amount] = bare(text).match(WITH_IT) || [];
  if (!food || !isAction(text) || !(amount || /\d/.test(food))) return null;
  const item = parseIngredient(amount ? `${amount} ${food}` : food);
  return item.amount && item.name ? item : null;
}
// „1 Zwiebel, 1 Chili“, „Zu einer Paste mixen“, „2 EL Tomatenmark, 800 ml Wasser“, „Verrühren und köcheln“: Stehen die
// Anweisungen immer unter ihren Zutaten, nennt jede am Anfang, worum es geht. Sonst wüsste man nicht, was zur Paste gehört
export function stepsBetween(src) {
  const own = src.lines.filter((l) => l.must && !l.loose);
  return [...new Set(own.map((l) => l.block))].some((block) => {
    const list = own.filter((l) => l.block === block);
    return !list.some((l) => l.kind === 'ingr' && l.group) && list.filter((l, i) => l.kind === 'step' && list[i - 1]?.kind === 'ingr').length >= 3;
  });
}
const OWN_OBJECT = rx(/^\P{L}*(?:die|den|das|der|the)(?!\p{L})|(?:^|[^\p{L}])(?:backofen|ofen|oven|духовк\p{L}*|masse|teig|mischung|mixture|dough|batter|тест[оа]|масс[ауы]|смесь)(?!\p{L})/iu);
function nameRuns(ingredients, steps) {
  if (!steps.length || ingredients.some((i) => i.group || !i.line)) return;
  const above = steps.map((s, k) => ingredients.filter((i) => i.line < s.lines[0] && i.line > (k ? steps[k - 1].lines[0] : 0)));
  const runs = above.filter((list) => list.length);
  if (runs.length < 3 || ingredients.some((i) => i.line > steps[steps.length - 1].lines[0])) return;
  steps.forEach((s, k) => {
    const names = [...new Set(above[k].map((i) => i.name))];
    // „Die Masse abkühlen lassen“ sagt selbst, worum es geht
    if (!names.length || names.length > 9 || OWN_OBJECT.test(s.text) || names.some((x) => overlap(x, s.text) > 0)) return;
    s.text = names.length === 1 && /^\d/.test(s.text) ? `${names[0]} ${s.text}` : `${names.join(', ')}: ${s.text}`; // „Reispapier 3 Sekunden einweichen“
  });
}

// Ersatz, wenn keine KI antwortet: die Zeilen der Vorlage selbst, ohne Übersetzung. Stehen dort nur Zutaten, bleibt steps leer.
// null, wenn das kein Rezept ergibt.
export function recipeFromSource(src, lang = 'de') {
  // Steht das Rezept zweimal da (zwei Sprachen) oder sind es mehrere, gilt das erste vollständige, am liebsten in der Sprache der App
  const blocks = [...new Set(src.lines.filter((l) => l.must).map((l) => l.block))].map((block) => {
    const own = src.lines.filter((l) => l.must && l.block === block);
    const steps = own.filter((l) => l.kind === 'step');
    const headed = src.lines.some((l) => l.kind === 'head' && l.block === block && !l.loose && headingOf(l.text)?.sec === 'ingr');
    const count = (test) => steps.filter((l) => test(tongue(l.text))).length;
    const [mine, other] = [count((x) => x === lang), count((x) => x && x !== lang)];
    const cyrillic = own.filter((l) => /[а-яё]{3}/iu.test(l.text));
    const latin = own.filter((l) => !cyrillic.includes(l)).map((l) => l.text).join(' ');
    const spoken = cyrillic.length > own.length / 2 ? 'ru' : turkish(latin) ? 'tr' : tongue(latin);
    return { block, headed, spoken, twice: mine >= 2 && other && mine >= other * 0.4, amounts: own.filter((l) => l.kind === 'ingr' && read(l).amount).length, all: own.length - steps.length, steps, mine: mine > other };
  }).filter((x) => x.amounts >= (x.steps.length || x.headed || x.all >= 4 ? 2 : 3) || (x.amounts && x.all >= 3 && x.steps.length >= 2) || (x.headed && (x.steps.length >= 2 ? x.all >= 3 || x.amounts : x.all >= 5))); // Unter „Zutaten“ reichen auch Namen ohne Mengen
  const best = blocks.find((x) => x.mine || (x.spoken === lang && blocks[0].spoken && blocks[0].spoken !== lang)) || blocks.find((x) => x.steps.length) || blocks[0];
  const told = !best || (best.amounts < 4 && best.steps.length > 1) ? fromSteps(src, lang) : null; // Die meisten Mengen stehen in den Schritten
  if (!best || (told && told.ingredients.length >= blocks.reduce((n, x) => n + x.all, 0) * 2 + 2)) return told;
  const early = best.headed ? [] : src.lines.filter((l) => !l.loose && l.kind === 'text' && l.n < (src.lines.find((x) => x.must && x.block === best.block)?.n || 0) && measuresIn(l.text).length && isAction(l.text));
  const spread = early.length > 1 && best.amounts < 6 && fromSteps(src, lang); // Anweisungen mit Mengen schon über der Liste
  if (spread && spread.ingredients.length > best.amounts) return spread;
  const lines = src.lines.filter((l) => l.block === best.block);
  // „Petersilie“ gleich unter der letzten Menge gehört auch ohne Überschrift dazu
  const listed = lines.filter((l) => l.kind === 'ingr' && l.must);
  lines.forEach((l) => { if (l.kind === 'ingr' && !l.must && !l.loose && (!l.gap || /^\P{L}*\((?:oder|or|или) /iu.test(l.text)) && listed.some((x) => x.n === l.n - 1) && !CHATTY.test(l.text) && !/[!?…]$/.test(l.text)) listed.push(l); });
  const ingredients = [];
  listed.sort((a, b) => a.n - b.n).forEach((l) => {
    const last = ingredients[ingredients.length - 1];
    if (last && l.option) last.note = [last.note, optionOf(l)].filter(Boolean).join(', ');
    else if (last && ASIDE.test(l.text)) last.note = [last.note, l.text.replace(/^\P{L}*?\( ?| ?\)[.,;]?$/gu, '')].filter(Boolean).join(', '); else ingredients.push(...ingredientsOf(l, lang));
  });
  // „100 g Zucker*“ und darunter „* oder Xylit“
  const starred = listed.filter((l) => /\p{L}\*/u.test(l.text));
  const foot = starred.length === 1 && lines.find((l) => l.kind === 'tip' && /^\s*\*/.test(l.text) && words(l.text) <= 8);
  if (foot) ingredients.filter((i) => i.line === starred[0].n).forEach((i) => { i.note = [i.note, bare(foot.text)].filter(Boolean).join(', '); });
  // Auch Sätze ohne Kochwort gehören dazu, wenn sie zwischen den Anweisungen, in deren Absatz oder gleich unter der Überschrift stehen
  const [first, last] = [best.steps[0], best.steps[best.steps.length - 1]];
  const from = first && (lines.filter((l) => l.kind === 'head' && l.n < first.n && l.n >= first.n - 6 && headingOf(l.text)?.sec === 'step').pop()?.n ?? first.n);
  const again = (l) => best.twice && !!tongue(l.text) && tongue(l.text) !== lang; // dasselbe noch einmal in einer anderen Sprache
  const near = (l) => !!first && ((l.n > from && l.n < last.n) || (!l.loose && (l.para === first.para || l.para === last.para)));
  const parts = lines.filter((l) => l.kind === 'step' && !again(l) && (l.must || (near(l) && words(l.text) >= 3 && (!l.loose || /[.…:)]$/.test(l.text)))));
  // „Kurz erklärt“ und darunter „Schritt für Schritt“: Fängt es noch einmal von vorn an, reicht die erste Fassung
  const start = parts.length > 5 && words(parts[0].text) >= 4 ? parts.findIndex((l, i) => i >= 3 && letters(l.text) === letters(parts[0].text)) : -1;
  if (start > 0) {
    const once = new Set(parts.slice(0, start).map((l) => letters(l.text)));
    if (parts.slice(start).filter((l) => once.has(letters(l.text))).length > 1 || start === parts.length - 1) parts.length = start; else parts.shift(); // sonst war der erste Satz nur ein Zitat über dem Rezept
  }
  // Kurze Sätze desselben Absatzes ergeben zusammen einen Schritt
  const steps = parts.reduce((all, l) => {
    const now = all[all.length - 1];
    const goesOn = now && ((!l.gap && /^(?:und|oder|sowie|and|or|и|или) \p{Ll}/u.test(bare(l.text)) && !/[.!?:…]\P{L}*$/u.test(now[now.length - 1].text)) || (words(l.text) <= 4 && OVEN_SET.test(bare(l.text))));
    if (now && (now[0].para === l.para || goesOn || (isBit(l.text) && !l.gap)) && now.reduce((n, x) => n + x.text.length, l.text.length) <= 320) now.push(l); else all.push([l]);
    return all;
  }, []).map(stepOf);
  // Das Öl aus „mit Öl benetzen (~2g)“ gehört auch auf die Einkaufsliste
  parts.forEach((l) => {
    const item = doWith(l.text);
    if (!item || ingredients.some((i) => overlap(i.name, item.name) > 0 || overlap(item.name, i.name) > 0)) return;
    const at = ingredients.findIndex((i) => i.line > l.n);
    ingredients.splice(at < 0 ? ingredients.length : at, 0, { ...ingredientOf({ ...l, item, group: '' }, lang), inStep: true });
  });
  nameGroups(ingredients, src.lines, null);
  steps.forEach((s) => {
    const l = src.lines[s.lines[0] - 1];
    const food = src.lines[l.n - 2];
    if (l.gap || !/^\P{L}*\([^()]+\)\P{L}*$/u.test(l.text) || food?.kind !== 'ingr' || !food.must) return;
    const [i, ...more] = ingredients.filter((x) => x.line === food.n);
    if (i && !more.length && !overlap(i.name, s.text)) s.text = /^\d/.test(s.text) ? `${i.name} ${s.text}` : `${i.name}: ${s.text}`;
  });
  nameRuns(ingredients.filter((i) => !i.inStep), steps);
  ingredients.forEach((i) => { delete i.inStep; });
  steps.forEach((s) => { s.text = s.text.replace(/(^|[\s(])~ ?(?=\d)/g, `$1${{ en: 'about ', ru: 'около ', pl: 'ok. ', tr: 'yaklaşık ' }[lang] || 'ca. '}`).replace(/(\d)(?=(?:min|std|sek|g|kg|ml|cm|мин|г|мл|см)(?!\p{L}))/giu, '$1 '); });
  // „Картофель - 700, Мясо - 630“: So große Zahlen ohne Einheit sind Gramm
  if (ingredients.filter((i) => !i.unit && i.amount >= 100).length >= 3 && !ingredients.some((i) => /^k?g$/.test(unitOf(i.unit).id))) {
    ingredients.forEach((i) => { if (!i.unit && i.amount >= 10) i.unit = unitLabel('g', lang); });
  }
  // Stehen noch andere Rezepte in der Vorlage? Dasselbe Rezept in einer zweiten Sprache hat dieselben Mengen
  const sums = (x) => src.lines.filter((l) => l.kind === 'ingr' && l.must && l.block === x.block).map((l) => read(l).amount).filter(Boolean);
  const same = (x) => { const [a, b] = [sums(x), sums(best)]; return a.filter((n) => { const at = b.indexOf(n); if (at >= 0) b.splice(at, 1); return at >= 0; }).length >= Math.min(a.length, a.length + b.length) * 0.7; };
  // „1 Avocado, 2 Eier, 150 g Mayonnaise“ gibt es in beiden Salaten: In derselben Sprache zählen auch die Namen
  const nameList = (x) => src.lines.filter((l) => l.kind === 'ingr' && l.must && l.block === x.block).map((l) => read(l).name);
  const otherDish = (x) => { const [a, b] = [nameList(x), nameList(best)]; return !!x.spoken && x.spoken === best.spoken && a.filter((n) => b.some((m) => Math.max(overlap(n, m), overlap(m, n)) > 0.6)).length < a.length / 2; };
  const others = blocks.filter((x) => x !== best && x.steps.length && x.all >= 4 && x.amounts >= 3 && !(x.spoken && best.spoken && x.spoken !== best.spoken) && (!same(x) || otherDish(x)));
  const twin = best === blocks[0] ? null : blocks.find((x) => x.block === best.block - 1);
  const twice = blocks.some((x) => x !== best && !!x.spoken && !!best.spoken && x.spoken !== best.spoken && x.amounts >= 2 && same(x));
  return { dish: others.length || twin ? dishAbove(src, best.block, others.length ? 0 : twin.block) : '', others: others.length, twice, ingredients, steps, tips: lines.filter((l) => l.kind === 'tip' && l !== foot && words(l.text) >= 3 && !(words(l.text) < 9 && /\?\P{L}*$/u.test(l.text)) && !(l.loose && !isTip(l.text))).map((l) => capital(bare(l.text).replace(/^\(((?:[^()]|\([^()]*\))+)\)$/, '$1').replace(/^(?:tipps?|tips?|совет)\s*[:!–-]\s*/iu, '').replace(/ :(?=\s)/g, ':'))).slice(0, 6) };
}

// Der Browser übersetzt ein Muster erst, wenn es gebraucht wird. Beim ersten Rezept nach dem Öffnen kostet das am Handy bis zu einer
// Sekunde. warmUp() liest vorher zwei Beispiele, während die App ohnehin auf den Link oder aufs Netz wartet. In kleinen Stücken,
// damit nichts ruckelt. Zwei Beispiele, weil der Browser Text mit und ohne kyrillische Buchstaben und Emojis getrennt übersetzt
const EXAMPLES = [`Schneller Nudelsalat mit Joghurt

Zutaten für 4 Personen:
500 g Nudeln
2-3 EL Olivenöl, mild
1 Dose (400 g) Mais
Salz und Pfeffer nach Geschmack
Für die Soße:
Joghurt 200 g
1/2 TL Senf

Zubereitung:
1. Die Nudeln kochen und 10 Minuten abkühlen lassen.
2. Joghurt mit Senf verrühren und alles mischen.

Tipp: Schmeckt auch mit 100 g Käse.
Folgt mir für mehr Rezepte! #nudelsalat #rezept`, `🥞 Сырники — быстрый завтрак
Ингредиенты:
Творог — 500 г
2 яйца
Мука – 3 ст. л.
Соль по вкусу
Приготовление:
Смешать творог с яйцами, добавить муку. Жарить на среднем огне 5 минут.
Cook the rice with 2 cups of water for 20 minutes.
Подписывайтесь на канал! 👉 #сырники`];
let warm = null;
export function warmUp() {
  const page = (text) => ({ title: 'Nudelsalat', text, recipe: { name: 'Nudelsalat', yield: '4 Portionen', ingredients: ['500 g Nudeln', '2 EL Öl'], steps: ['Die Nudeln 10 Minuten kochen.', 'Alles mischen.'] } });
  const pieces = EXAMPLES.flatMap((text) => [
    ...text.split('\n').flatMap((line, i, all) => [() => parseIngredient(line), () => isAction(line), () => headingOf(line), ...(i % 4 === 3 ? [() => readSource(all.slice(0, i + 1).join('\n'))] : [])]),
    () => titleIn(readSource(text)), () => servingsIn(readSource(text)), () => recipeFromSource(readSource(text)), () => pageSource(page(text)), () => recipeFromSource(pageSource(page(text)))]);
  warm ||= (async () => {
    while (pieces.length) {
      await new Promise((ok) => { setTimeout(ok, 0); });
      // Höchstens so lange am Stück, dass Tippen und Animationen flüssig bleiben
      for (const end = Date.now() + 8; pieces.length && Date.now() < end;) pieces.shift()();
    }
    return true;
  })().catch(() => false);
  return warm;
}
