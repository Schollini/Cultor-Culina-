// Kategorisierung nach Zutaten/Backen/Desserts/Ernährung, Ländern, Suche & Sortierung (DE/EN/RU).
import { catLabel, catBookTitle, cuiLabel, cuiBookTitle, sortLabel, locale } from './i18n.js';

export const plain = (s) => String(s || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ß/g, 'ss')
  .replace(/ı/g, 'i')
  .replace(/ё/gi, 'е')
  .toLowerCase()
  .trim();

// Unicode-sichere Wortgrenzen (funktioniert mit Lateinisch UND Kyrillisch ohne Lookbehind)
const wordRe = (pattern, flags = 'u') => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${pattern})(?=$|[^\\p{L}\\p{N}])`, flags);

export const CATEGORIES = [
  { id: 'pasta', label: 'Pasta', bookTitle: 'Pasta & Nudeln', theme: 'terracotta' },
  { id: 'reis', label: 'Reis', bookTitle: 'Reis-Küche', theme: 'ochre' },
  { id: 'kartoffeln', label: 'Kartoffeln', bookTitle: 'Kartoffel-Klassiker', theme: 'espresso' },
  { id: 'haehnchen', label: 'Hähnchen', bookTitle: 'Hähnchen & Geflügel', theme: 'navy' },
  { id: 'schwein', label: 'Schwein', bookTitle: 'Deftig vom Schwein', theme: 'burgundy' },
  { id: 'rind', label: 'Rind', bookTitle: 'Rind & Braten', theme: 'plum' },
  { id: 'fleisch', label: 'Fleisch', bookTitle: 'Fleisch-Küche', theme: 'espresso' },
  { id: 'fisch', label: 'Fisch', bookTitle: 'Fisch & Meeresfrüchte', theme: 'navy' },
  { id: 'dessert', label: 'Dessert', bookTitle: 'Desserts & Süßes', theme: 'plum' },
  { id: 'backen', label: 'Backen & Kuchen', bookTitle: 'Backen & Kuchen', theme: 'ochre' },
  { id: 'plaetzchen', label: 'Plätzchen & Kekse', bookTitle: 'Plätzchen & Kekse', theme: 'terracotta' },
  { id: 'vegetarisch', label: 'Vegetarisch', bookTitle: 'Vegetarische Küche', theme: 'olive' },
  { id: 'vegan', label: 'Vegan', bookTitle: 'Vegane Küche', theme: 'sage' },
];

export const categoryById = (id) => {
  const c = CATEGORIES.find((x) => x.id === id);
  return c ? { ...c, label: catLabel(c.id), bookTitle: catBookTitle(c.id) } : null;
};

export const CUISINES = [
  { id: 'italienisch', label: 'Italienisch', bookTitle: 'Italienische Küche', theme: 'terracotta' },
  { id: 'deutsch', label: 'Deutsch', bookTitle: 'Deutsche Küche', theme: 'espresso' },
  { id: 'osteuropaeisch', label: 'Osteuropäisch', bookTitle: 'Osteuropäische Küche', theme: 'burgundy' },
  { id: 'asiatisch', label: 'Asiatisch', bookTitle: 'Asiatische Küche', theme: 'navy' },
  { id: 'mexikanisch', label: 'Mexikanisch', bookTitle: 'Mexikanische Küche', theme: 'ochre' },
  { id: 'indisch', label: 'Indisch', bookTitle: 'Indische Küche', theme: 'burgundy' },
  { id: 'griechisch', label: 'Griechisch', bookTitle: 'Griechische Küche', theme: 'navy' },
  { id: 'tuerkisch', label: 'Türkisch', bookTitle: 'Türkische Küche', theme: 'burgundy' },
  { id: 'orientalisch', label: 'Orientalisch', bookTitle: 'Orientalische Küche', theme: 'plum' },
  { id: 'franzoesisch', label: 'Französisch', bookTitle: 'Französische Küche', theme: 'plum' },
  { id: 'amerikanisch', label: 'Amerikanisch', bookTitle: 'Amerikanische Küche', theme: 'burgundy' },
  { id: 'spanisch', label: 'Spanisch', bookTitle: 'Spanische Küche', theme: 'terracotta' },
];

export const cuisineById = (id) => {
  const c = CUISINES.find((x) => x.id === id);
  return c ? { ...c, label: cuiLabel(c.id), bookTitle: cuiBookTitle(c.id) } : null;
};

export const SORTS = [
  { id: 'newest', label: 'Neueste' },
  { id: 'fast', label: 'Schnellste' },
  { id: 'az', label: 'A–Z' },
  { id: 'ingredient', label: 'Kategorie' },
];

export const sortById = (id) => {
  const s = SORTS.find((x) => x.id === id);
  return s ? { ...s, label: sortLabel(s.id) } : null;
};

const RE_PASTA = wordRe('pasta|nudeln?|noodles?|spaghetti|penne|rigatoni|fusilli|tagliatelle|fettuccine|linguine|lasagne\\w*|lasagna\\w*|gnocchi|ravioli|tortellini|makkaroni|farfalle|orzo|udon|ramen|glasnudeln?|mienudeln?|reisnudeln?|spatzle|cannelloni|bandnudeln?|macaroni|maccheroni|bucatini|orecchiette|pappardelle|conchiglie\\w*|cavatappi|casarecce|paccheri|vermicelli|capellini|ditalini|spirelli|tortiglioni|\\w*nudeln?|паст[ауые]|макарон[а-я]*|спагетти|лазань[а-я]*|лапш[а-я]*|феттуч[а-я]*|равиоли');
// „паста“ heißt auf Russisch auch Paste (Tomatenmark, Erdnussmus); das ist keine Pasta
const RE_PASTA_NOISE = wordRe('томатн[а-я]* паст[а-я]*|арахисов[а-я]* паст[а-я]*|кунжутн[а-я]* паст[а-я]*|орехов[а-я]* паст[а-я]*|шоколадн[а-я]* паст[а-я]*|паст[а-я]* карри|карри[- ]паст[а-я]*|паст[а-я]* мисо', 'gu');
const RE_REIS = wordRe('risotto\\w*|arborio|carnaroli|basmati\\w*|jasminreis|duftreis|naturreis|milchreis|sushi\\w*|paella|biryani|klebreis|wildreis|langkornreis|rundkornreis|parboiled|reis|rice|рис|риса|рисом|рису|ризотто|плов[а-я]*|суши');
const RE_REIS_NOISE = wordRe('reisessig|reismehl|reiswein|reispapier|reissirup|reisnudeln?|reismilch|reiswaffel\\w*|rice vinegar|rice flour|rice noodles?|rice paper|рисовая мука|рисовый уксус|рисовая лапша|рисовая бумага', 'gu');
const RE_KARTOFFEL = wordRe('kartoffel\\w*|susskartoffel\\w*|pommes|kartoffelpuree|rosti|klosse|knodel|bratkartoffeln?|ofenkartoffeln?|wedges|pellkartoffeln?|salzkartoffeln?|stampfkartoffeln?|potatoe?s?|mashed potatoe?s?|fries|картофел[а-я]*|картошк[а-я]*|драник[а-я]*|картофельное пюре');

// Kartoffelstärke und Kartoffelmehl machen noch kein Kartoffelgericht
const RE_KARTOFFEL_NOISE = wordRe('kartoffelstarke|kartoffelmehl|speisestarke|potato starch|potato flour|картофельн[а-я]* крахмал[а-я]*', 'gu');

const RE_HAEHNCHEN = wordRe('hahnchen\\w*|hanchen\\w*|huhn\\w*|geflugel\\w*|pute\\w*|truthahn\\w*|chicken\\w*|turkey\\w*|poultry|poulet\\w*|masthahn\\w*|broiler\\w*|куриц[а-я]*|курин[а-я]*|индейк[а-я]*|цыпл[а-я]*');
const RE_SCHWEIN = wordRe('schwein\\w*|\\w*speck\\w*|bacon\\w*|\\w*schinken\\w*|ham|pork\\w*|pancetta|guanciale|salami|bratwurst|chorizo|kasseler|kassler|mett|mettwurst\\w*|mettbrotchen|nduja|mortadella|cabanossi|krakauer|rippchen|eisbein|spareribs|pulled pork|prosciutto|krustenbraten|schnitzel|свинин[а-я]*|свино[а-я]*|бекон[а-я]*|ветчин[а-я]*|сало|салями|колбас[а-я]*');
const RE_RIND = wordRe('rind\\w*|beef\\w*|roastbeef|entrecote|tafelspitz|brisket|corned beef|bolognese|gulasch|goulash|steak\\w*|говядин[а-я]*|говяж[а-я]*|стейк[а-я]*|гуляш[а-я]*|болоньезе');
const RE_OTHER_MEAT = wordRe('lamm\\w*|lamb|kalb\\w*|veal|ente|enten\\w*|duck|gans|ganse\\w*|hirsch\\w*|reh\\w*|wildschwein\\w*|hackfleisch\\w*|hack|gehacktes|faschiertes|hackball\\w*|frikadelle\\w*|cevapcici|sucuk|merguez|doner\\w*|gyros\\w*|kebap|kebab|rinderhack|schweinehack|minced meat|ground meat|\\w*wurst\\w*|kaninchen\\w*|sausage\\w*|salsiccia|leberkase|bresaola|carpaccio|fleisch\\w*|meat|bolognesesauce|мяс[а-я]*|фарш[а-я]*|баранин[а-я]*|телятин[а-я]*|утк[а-я]*|сосиск[а-я]*|котлет[а-я]*');
const RE_FISH = wordRe('fisch\\w*|fish|lachs\\w*|salmon|thunfisch\\w*|tuna|garnele\\w*|shrimps?|prawns?|scampi|kabeljau|cod|forelle\\w*|trout|dorsch|seelachs|makrele|hering|sardelle\\w*|anchovis|muschel\\w*|tintenfisch|calamari|krabbe\\w*|hummer|matjes|pangasius|zander|dorade|fischsauce|austernsauce|рыб[а-я]*|лосос[а-я]*|семг[а-я]*|форел[а-я]*|тунец|тунц[а-я]*|креветк[а-я]*|кальмар[а-я]*|миди[а-я]*|селедк[а-я]*|сельдь');

// Brühe macht aus einem Gericht noch kein Hähnchengericht, vegetarisch ist es damit aber auch nicht
const RE_MEAT_BROTH = wordRe('(?:huhner|hahnchen|geflugel|rinder|rinds|kalbs|fleisch|knochen|schweine|wild|fisch)\\w*(?:bruhe|fond|bouillon|kraftbruhe)\\w*|(?:chicken|beef|meat|bone|veal|fish) (?:stock|broth|bouillon)|(?:курин|говяж|мясн|рыбн)[а-я]* бульон[а-я]*|бульон[а-я]* (?:курин|говяж|мясн|рыбн)[а-я]*', 'gu');
const RE_GELATINE = wordRe('gelatine\\w*|gelatin|blattgelatine|желатин[а-я]*');

// Fisch & Meeresfrüchte als Hauptzutat (Fisch-/Austernsauce und Sardellen zum Würzen zählen nicht)
const RE_FISH_MAIN = wordRe('fisch(?!sauce|sosse|fond)\\w*|fish(?! sauce)|lachs\\w*|salmon|thunfisch\\w*|tuna|garnele\\w*|shrimps?|prawns?|scampi|kabeljau|cod|forelle\\w*|trout|dorsch|seelachs|makrele|hering|muschel\\w*|tintenfisch|calamari|oktopus|krabbe\\w*|hummer|matjes|pangasius|zander|dorade|wolfsbarsch|rotbarsch|scholle|heilbutt|sushi\\w*|sashimi|ceviche|рыб[а-я]*|лосос[а-я]*|семг[а-я]*|форел[а-я]*|тунец|тунц[а-я]*|креветк[а-я]*|кальмар[а-я]*|миди[а-я]*|селедк[а-я]*|сельдь|суши');
const RE_DESSERT = wordRe('dessert\\w*|nachtisch|nachspeise\\w*|sussspeise\\w*|tiramisu|mousse|pudding|panna cotta|creme brulee|crema catalana|parfait|trifle|crumble|eiscreme|speiseeis|sorbet|gelato|ice cream|milchreis|griessbrei|kaiserschmarrn|pfannkuchen|pancakes?|crepes?|waffeln?|waffles?|kompott|rote grutze|cheesecake|kasekuchen|brownies?|blondies?|baklava|churros|clafoutis|schokomousse|fruchtdessert|десерт[а-я]*|тирамису|пудинг[а-я]*|мусс[а-я]*|морожен[а-я]*|сорбет|панна котт[а-я]*|сырник[а-я]*|запеканк[а-я]*|блин[а-я]*|оладь[а-я]*|вафл[а-я]*|сладк[а-я]*|компот[а-я]*|чизкейк[а-я]*|брауни');
const RE_BACKEN = wordRe('backen|backrezept\\w*|baking|baked|geback\\w*|pastry|kuchen\\w*|cake\\w*|torte\\w*|tarte\\w*|tart\\w*|pie\\w*|muffins?|cupcakes?|gugelhupf|kasekuchen|cheesecake|apfelkuchen|schokoladenkuchen|ruhrkuchen|blechkuchen|hefezopf|hefeteig|murbeteig|blatterteig|strudel|stollen|brownies?|blondies?|brot|brotchen|fladenbrot|focaccia|ciabatta|brioche|croissant\\w*|scones?|zimtschnecken?|cinnamon rolls?|donuts?|berliner|krapfen|выпечк[а-я]*|торт[а-я]*|пирог[а-я]*|пирожк[а-я]*|кекс[а-я]*|маффин[а-я]*|капкейк[а-я]*|шарлотк[а-я]*|чизкейк[а-я]*|бисквит[а-я]*|штрудел[а-я]*|кулич[а-я]*|хлеб[а-я]*|булочк[а-я]*|лепешк[а-я]*|ватрушк[а-я]*|круассан[а-я]*|слоен[а-я]*');
const RE_PLAETZCHEN = wordRe('platzchen|plazchen|kekse?|cookies?|biscuits?|biscotti|cantuccini|kipferl|vanillekipferl|makronen?|lebkuchen|spekulatius|zimtsterne?|spritzgeback|butterplatzchen|ausstechplatzchen|shortbread|macarons?|baiser|meringue|haferkekse?|schokokekse?|weihnachtsgeback|weihnachtsplatzchen|печень[а-я]*|пряник[а-я]*|бискотти|макаронс?|рогалик[а-я]*|хворост|орешки со сгущенкой');

const RE_VEGAN_SUBST = wordRe('(vegane?[rnms]?|veggie|vegetarische?[rnms]?|pflanzliche?[rnms]?|plant-based|soja|soy|tofu|seitan|tempeh|lupinen?|erbsen?|веган[а-я]*|соев[а-я]*|тофу)\\s*[-]?\\s*(speck|bacon|schinken|salami|wurst\\w*|bratwurst|schnitzel|hack\\w*|fleisch|meat|steak|gulasch|bolognese|burger|patty|parmesan|\\w*kase|cheese|creme|joghurt|yogurt|quark|butter|sahne|cream|milch|milk|mayo|mayonnaise|ei|eier|eggs?|сыр[а-я]*|молок[а-я]*|сливк[а-я]*|масл[а-я]*|мяс[а-я]*)', 'gu');
const RE_PLANT_DAIRY = wordRe('kokosmilch|coconut milk|hafermilch|oat milk|mandelmilch|almond milk|sojamilch|soy milk|reismilch|rice milk|cashewmilch|dinkelmilch|pflanzenmilch|kokossahne|coconut cream|hafersahne|sojasahne|sojajoghurt|kokosjoghurt|kokoscreme|erdnussbutter|peanut butter|mandelbutter|almond butter|cashewbutter|pistazienbutter|kakaobutter|sheabutter|nussbutter|кокосовое молоко|овсяное молоко|миндальное молоко|соевое молоко|растительное масло|подсолнечное масло|оливковое масло|арахисовая паста', 'gu');
const RE_POULTRY_CUTS = wordRe('(geflugel|hahnchen|huhn|puten|chicken|turkey|kalb|rind|lamm)\\s*[-]?\\s*(schnitzel|wurst\\w*|salami|schinken|geschnetzeltes|hack)', 'gu');
const RE_NON_MEAT_WORDS = wordRe('blumenkohlsteak\\w*|sellerieschnitzel|kohlrabischnitzel|auberginenschnitzel|fruchtfleisch|kokosfleisch|tomatenfleisch|wildkrauter|wildbeeren|wildpilze|wildreis|orangenschale|kalbsfond ersatz|мякоть', 'gu');

const RE_DAIRY_EGG = wordRe('\\w*milch|milk|\\w*sahne|heavy cream|sour cream|whipping cream|kochcreme|\\w*butter|butter|buttermilch|buttermilk|\\w*joghurt|yogurt|yoghurt|quark|skyr|schmand|creme fraiche|\\w*kase|cheese|parmesan|pecorino|mozzarella|feta|cheddar|gouda|emmentaler|ricotta|mascarpone|burrata|halloumi|gorgonzola|camembert|brie|ei|eier|eiern|eigelb\\w*|eiweiss|eiklar|vollei|cremefine|philadelphia|milchpulver|\\w*milchschokolade|\\w*vollmilch\\w*|nutella|eggs?|egg yolk|egg white|honig|honey|gelatine|gelatin|schmalz|lard|mayonnaise|mayo|ghee|molke|whey|kefir|молок[а-я]*|сливк[а-я]*|сливочн[а-я]*|творог[а-я]*|творожн[а-я]*|сметан[а-я]*|кефир[а-я]*|йогурт[а-я]*|сыр|сыра|сыром|сыру|сыры|пармезан|моцарелл[а-я]*|яйц[а-я]*|яиц[а-я]*|желт[а-я]*|белк[а-я]*|мед|меда|медом|желатин[а-я]*|майонез[а-я]*');

const CUISINE_RULES = [
  ['italienisch', wordRe('italien\\w*|italian|итальян[а-я]*|spaghetti|penne|rigatoni|tagliatelle|fettuccine|linguine|lasagne\\w*|lasagna\\w*|gnocchi|ravioli|tortellini|risotto|pizza|pesto|carbonara|bolognese|arrabbiata|aglio|parmesan|pecorino|mozzarella|burrata|mascarpone|ricotta|guanciale|pancetta|prosciutto|tiramisu|focaccia|ciabatta|bruschetta|minestrone|saltimbocca|ossobuco|caprese|bucatini|orecchiette|пицц[а-я]*|песто|карбонар[а-я]*|ризотто|тирамису|лазань[а-я]*')],
  ['deutsch', wordRe('deutsch\\w*|german|немецк[а-я]*|bayrisch\\w*|bayerisch\\w*|schwabisch\\w*|spatzle|kasespatzle|schnitzel|bratwurst|currywurst|sauerkraut|roulade\\w*|sauerbraten|maultaschen|kartoffelsalat|eintopf|gulasch|klosse|knodel|semmelknodel|reibekuchen|kartoffelpuffer|leberkase|kasseler|schweinebraten|tafelspitz|flammkuchen|kaiserschmarrn|zwiebelkuchen|labskaus|grunkohl|frikadelle\\w*|bulette\\w*|konigsberger|senfeier|stollen|lebkuchen|vanillekipferl|шницел[а-я]*|штоллен')],
  ['osteuropaeisch', wordRe('russisch\\w*|russian|ukrain\\w*|polnisch\\w*|polish|osteurop\\w*|русск[а-я]*|украинск[а-я]*|польск[а-я]*|славянск[а-я]*|borschtsch|borscht|pelmeni|wareniki|vareniki|blini|syrniki|soljanka|schaschlik|plov|piroggen|pierogi|golubtsy|kohlrouladen|lepeschki|борщ[а-я]*|пельмен[а-я]*|вареник[а-я]*|блин[а-я]*|сырник[а-я]*|солянк[а-я]*|шашлык[а-я]*|плов[а-я]*|пирожк[а-я]*|голубц[а-я]*|лепешк[а-я]*|окрошк[а-я]*|драник[а-я]*|шарлотк[а-я]*|кулич[а-я]*|ватрушк[а-я]*')],
  ['asiatisch', wordRe('asiat\\w*|asian|asia|japan\\w*|chines\\w*|thai\\w*|korean\\w*|vietnam\\w*|азиат[а-я]*|японск[а-я]*|китайск[а-я]*|тайск[а-я]*|корейск[а-я]*|sojasauce|sojasosse|soy sauce|teriyaki|ramen|udon|sushi|wok|pad thai|dim sum|gyoza|kimchi|bibimbap|bulgogi|pho|banh mi|fruhlingsrolle\\w*|spring rolls?|glasnudeln?|mienudeln?|reisnudeln?|miso\\w*|sesamol|sesame oil|reisessig|fischsauce|austernsauce|hoisin|sriracha|gochujang|katsu|karaage|yakitori|edamame|pak choi|bok choy|zitronengras|galgant|kaffirlimette|sweet chili|chow mein|chop suey|satay|fried rice|gebratener reis|соевый соус|терияки|рамен|суши|кимчи|вок')],
  ['mexikanisch', wordRe('mexik\\w*|mexican|мексикан[а-я]*|tex-?mex|tacos?|burritos?|quesadillas?|enchiladas?|fajitas?|nachos?|guacamole|salsa|jalapenos?|chipotle|tortillas?|chili con carne|chili sin carne|chimichanga|pico de gallo|elote|schwarze bohnen|тако|буррито|кесадиль[а-я]*|гуакамоле|тортиль[а-я]*')],
  ['indisch', wordRe('indisch\\w*|indian|india\\w*|индийск[а-я]*|tikka|masala|garam masala|tandoori|biryani|naan|chapati|dal|dhal|dahl|paneer|korma|vindaloo|butter chicken|palak|samosas?|chutney|raita|currypulver|карри|масала|наан|самоса|бирьяни')],
  ['griechisch', wordRe('griech\\w*|greek|греческ[а-я]*|gyros|tzatziki|zaziki|souvlaki|moussaka|bifteki|metaxa|kritharaki|bauernsalat|spanakopita|dolmades|stifado|saganaki|гирос|дзадзики|мусака')],
  ['tuerkisch', wordRe('turkisch\\w*|turkish|turkei|турецк[а-я]*|kunefe|kofte|kofta|lahmacun|pide|borek|burek|gozleme|menemen|doner|kebap|iskender|adana|sucuk|ayran|cacik|ezme|simit|manti|kadayif|baklava|lokum|sutlac|mercimek|karniyarik|imam bayildi|yufka|kumpir|пахлав[а-я]*|кюнефе|лахмаджун|долма')],
  ['orientalisch', wordRe('oriental\\w*|middle eastern|libanes\\w*|arabisch\\w*|persisch\\w*|marokkan\\w*|syrisch\\w*|восточн[а-я]*|falafel|hummus|tahini|tahina|shakshuka|schakschuka|couscous|bulgur|shawarma|schawarma|harissa|ras el hanout|baharat|zaatar|sumach|granatapfelsirup|baba ganoush|tabbouleh|taboule|tajine|kunafa|knafeh|kanafeh|фалафел[а-я]*|хумус|шакшук[а-я]*|кус-?кус|булгур|кебаб')],
  ['franzoesisch', wordRe('franzos\\w*|french|француз[а-я]*|quiche|ratatouille|crepes?|galette|bouillabaisse|coq au vin|boeuf bourguignon|dauphinois|tarte tatin|croque|baguette|brioche|croissant\\w*|bechamel|dijon|provence|cassoulet|nicoise|vichyssoise|creme brulee|mousse au chocolat|clafoutis|киш|рататуй|круассан[а-я]*|крем-брюле|бриош[а-я]*')],
  ['amerikanisch', wordRe('amerikan\\w*|american|usa|американ[а-я]*|burger|cheeseburger|pulled pork|spareribs|bbq|barbecue|mac and cheese|mac n cheese|coleslaw|pancakes?|brownies?|cheesecake|buffalo wings|chicken wings|cornbread|sloppy joe|bagel|clam chowder|cobb salad|caesar salad|cajun|jambalaya|бургер[а-я]*|панкейк[а-я]*|брауни|чизкейк[а-я]*')],
  ['spanisch', wordRe('spanisch\\w*|spanish|испанск[а-я]*|paella|tapas|gazpacho|patatas bravas|aioli|chorizo|gambas al ajillo|albondigas|empanadas?|pimientos de padron|churros|crema catalana|serrano|manchego|паэль[а-я]*|тапас|гаспачо|чуррос')],
];

// Ausdrückliche Herkunft im Titel oder in den Stichworten („türkische Version“) schlägt jede Zutat
const CUISINE_EXPLICIT = {
  italienisch: wordRe('italien\\w*|italian\\w*|итальян[а-я]*'),
  deutsch: wordRe('deutsch\\w*|german|немецк[а-я]*|bayrisch\\w*|bayerisch\\w*|schwabisch\\w*'),
  osteuropaeisch: wordRe('russisch\\w*|russian|ukrain\\w*|polnisch\\w*|polish|osteurop\\w*|русск[а-я]*|украинск[а-я]*|польск[а-я]*|славянск[а-я]*'),
  asiatisch: wordRe('asiat\\w*|asian|japan\\w*|chines\\w*|thai\\w*|korean\\w*|koreanisch\\w*|vietnam\\w*|азиат[а-я]*|японск[а-я]*|китайск[а-я]*|тайск[а-я]*|корейск[а-я]*'),
  mexikanisch: wordRe('mexik\\w*|mexican|мексикан[а-я]*|tex-?mex'),
  indisch: wordRe('indisch\\w*|indian|индийск[а-я]*'),
  griechisch: wordRe('griech\\w*|greek|греческ[а-я]*'),
  tuerkisch: wordRe('turkisch\\w*|turkish|turkei|турецк[а-я]*'),
  orientalisch: wordRe('oriental\\w*|middle eastern|libanes\\w*|arabisch\\w*|persisch\\w*|marokkan\\w*|syrisch\\w*|восточн[а-я]*'),
  franzoesisch: wordRe('franzos\\w*|french|француз[а-я]*'),
  amerikanisch: wordRe('amerikan\\w*|american|американ[а-я]*'),
  spanisch: wordRe('spanisch\\w*|spanish|испанск[а-я]*'),
};
const firstAt = (re, text) => { const m = re.exec(text); return m ? m.index : -1; };

// Eine klare Küche pro Rezept:
// 1. von der KI bzw. von Hand gesetzt (r.cuisine), 2. ausdrücklich im Titel/Stichwort genannt,
// 3. typische Gerichte und Zutaten mit Punkten (Titel zählt mehr als eine einzelne Zutat).
export function classifyCuisine(r) {
  if (!r) return [];
  if (r.cuisine === 'none') return [];
  if (r.cuisine && CUISINES.some((c) => c.id === r.cuisine)) return [r.cuisine];
  const title = plain(r.title);
  const tags = plain((r.tags || []).join(' '));
  const head = `${title} ${tags}`;
  const named = Object.entries(CUISINE_EXPLICIT)
    .map(([id, re]) => [id, firstAt(re, head)])
    .filter(([, at]) => at >= 0)
    .sort((a, b) => a[1] - b[1]);
  if (named.length) return [named[0][0]];
  const desc = plain(r.description);
  const ingr = (r.ingredients || []).map((i) => plain(`${i.name || ''} ${i.note || ''}`));
  const scored = [];
  for (const [id, re] of CUISINE_RULES) {
    let score = 0;
    if (re.test(title)) score += 3;
    if (re.test(tags)) score += 2;
    if (re.test(desc)) score += 1;
    score += ingr.filter((x) => re.test(x)).length;
    if (score >= 2) scored.push([id, score]);
  }
  const all = `${head} ${desc} ${ingr.join(' ')}`;
  if (!scored.some(([id]) => id === 'griechisch') && wordRe('feta|фета').test(all) && wordRe('oliven\\w*|olives?|oregano|pita|orzo|оливк[а-я]*|орегано').test(all)) {
    scored.push(['griechisch', 2.5]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, 1);
}

export const primaryCuisine = (r) => classifyCuisine(r)[0] || '';

export function cuisineCounts(recipes = []) {
  const counts = Object.fromEntries(CUISINES.map((c) => [c.id, 0]));
  for (const r of recipes) {
    for (const id of classifyCuisine(r)) {
      if (id in counts) counts[id] += 1;
    }
  }
  return counts;
}

// Kategorien eines Rezepts:
// 1. beim Import oder von Hand festgelegt (r.categories). „Vegetarisch“ und „vegan“ gelten nur, wenn nicht doch Fleisch
//    oder Fisch in den Zutaten steht; hat der Mensch die Kategorien selbst gewählt (r.catsByHand), gilt seine Wahl.
// 2. sonst nach Regeln: Grundzutaten (Pasta, Reis, Kartoffeln), Fleisch und Fisch nur nach den
//    tatsächlichen ZUTATEN (ein Titel wie „Sushi Lasagne“ oder „Zucchini-Lasagne“ macht noch keine
//    Pasta), die Beschreibung zählt nicht mit („passt zu Steak“). Ohne Zutatenliste zählt der Titel.
export function classifyRecipe(r) {
  if (!r) return [];
  if (Array.isArray(r.categories) && r.categories.length) {
    const valid = r.categories.filter((id) => CATEGORIES.some((c) => c.id === id));
    if (['haehnchen', 'schwein', 'rind'].some((id) => valid.includes(id)) && !valid.includes('fleisch')) valid.push('fleisch');
    const meat = !r.catsByHand && (valid.includes('vegetarisch') || valid.includes('vegan')) && (valid.includes('fleisch') || valid.includes('fisch') || !categoriesByRules(r).includes('vegetarisch'));
    const kept = meat && r.ingredients?.length ? valid.filter((id) => id !== 'vegetarisch' && id !== 'vegan') : valid;
    if (kept.length) return CATEGORIES.map((c) => c.id).filter((id) => kept.includes(id));
  }
  return categoriesByRules(r);
}

// Beim Import: Grundzutaten, Fleisch und Fisch liest die App selbst aus den Zutaten. Die KI entscheidet die Art des
// Gerichts (Dessert, Gebäck) und nennt Fleisch oder Fisch, die in der Wortliste fehlen.
export function settleCategories(r) {
  const ai = new Set((r?.categories || []).filter((id) => CATEGORIES.some((c) => c.id === id)));
  if (!r?.ingredients?.length || !ai.size) return [...ai];
  const out = new Set(categoriesByRules(r));
  for (const id of ['dessert', 'backen', 'plaetzchen']) { if (ai.has(id)) out.add(id); else out.delete(id); }
  const kinds = ['haehnchen', 'schwein', 'rind'];
  // Nennt die KI Fleisch und „vegetarisch“ zugleich, hat sie geraten
  const trusted = !ai.has('vegetarisch') && !out.has('fisch');
  if (!out.has('fleisch') && trusted && (ai.has('fleisch') || kinds.some((id) => ai.has(id)))) ['fleisch', ...kinds].filter((id) => ai.has(id) || id === 'fleisch').forEach((id) => out.add(id));
  else if (out.has('fleisch') && !kinds.some((id) => out.has(id)) && kinds.filter((id) => ai.has(id)).length === 1) out.add(kinds.find((id) => ai.has(id)));
  if (ai.has('fisch') && !ai.has('vegetarisch')) out.add('fisch');
  if (out.has('fleisch') || out.has('fisch')) { out.delete('vegetarisch'); out.delete('vegan'); }
  if (!ai.has('vegan')) out.delete('vegan');
  return CATEGORIES.map((c) => c.id).filter((id) => out.has(id));
}

function categoriesByRules(r) {
  const tagsText = plain((r.tags || []).join(' '));
  const titleText = plain(r.title || '');
  const ingList = (r.ingredients || []).map((i) => plain(`${i.name || ''}`)).filter(Boolean);
  const ingRaw = (r.ingredients || []).map((i) => `${i.name || ''} ${i.note || ''}`).join(' ');
  const hasIngs = ingList.length > 0;
  // Worauf die Zutaten-Kategorien schauen: die Zutaten selbst, sonst Titel und Stichworte
  const baseText = hasIngs ? plain(ingList.join(' ; ')) : plain(`${r.title || ''} ${tagsText}`);
  const coreText = plain(`${r.title || ''} ${tagsText} ${ingRaw}`);

  const allMeat = (hasIngs ? plain(ingRaw) : coreText).replace(RE_VEGAN_SUBST, ' ');
  const meatText = allMeat
    .replace(RE_MEAT_BROTH, ' ')
    .replace(RE_NON_MEAT_WORDS, ' ');
  const porkText = meatText.replace(RE_POULTRY_CUTS, ' ');
  const cleanedForDairy = plain(`${tagsText} ${ingRaw || r.title || ''}`)
    .replace(RE_VEGAN_SUBST, ' ')
    .replace(RE_PLANT_DAIRY, ' ');

  const hasVeganTag = wordRe('vegan\\w*|веган[а-я]*').test(tagsText) || wordRe('vegan\\w*|веган[а-я]*').test(titleText);
  const hasVegTag = wordRe('vegetarisch\\w*|vegetarian|вегетариан[а-я]*').test(tagsText) || wordRe('vegetarisch\\w*|vegetarian|вегетариан[а-я]*').test(titleText);

  const out = [];
  if (RE_PASTA.test(baseText.replace(RE_PASTA_NOISE, ' '))) out.push('pasta');
  if (RE_REIS.test(baseText.replace(RE_REIS_NOISE, ' '))) out.push('reis');
  if (RE_KARTOFFEL.test(baseText.replace(RE_KARTOFFEL_NOISE, ' '))) out.push('kartoffeln');

  const isChicken = RE_HAEHNCHEN.test(meatText);
  const isPork = RE_SCHWEIN.test(porkText);
  const isBeef = RE_RIND.test(meatText);
  const isOtherMeat = RE_OTHER_MEAT.test(meatText);
  const veg = hasVeganTag || hasVegTag;
  const isMeat = !veg && (isChicken || isPork || isBeef || isOtherMeat);
  const isFishAny = !veg && RE_FISH.test(meatText);
  const isFishMain = !veg && RE_FISH_MAIN.test(meatText);

  if (isChicken && !veg) out.push('haehnchen');
  if (isPork && !veg) out.push('schwein');
  if (isBeef && !veg) out.push('rind');
  if (isMeat) out.push('fleisch');
  if (isFishMain) out.push('fisch');

  // Art des Gerichts: Titel und Stichworte zählen hier (ein Kuchen ist ein Kuchen)
  const isCookie = RE_PLAETZCHEN.test(coreText);
  const isBaking = RE_BACKEN.test(coreText) || isCookie;
  const isDessert = RE_DESSERT.test(coreText) || isCookie;

  if (isDessert) out.push('dessert');
  if (isBaking) out.push('backen');
  if (isCookie) out.push('plaetzchen');

  const nonVeg = isMeat || isFishAny || (!veg && (new RegExp(RE_MEAT_BROTH.source, 'u').test(allMeat) || RE_GELATINE.test(allMeat)));
  const isVegetarian = hasVegTag || hasVeganTag || (hasIngs && !nonVeg);
  const isVegan = hasVeganTag || (hasIngs && !nonVeg && !RE_DAIRY_EGG.test(cleanedForDairy));

  if (isVegetarian) out.push('vegetarisch');
  if (isVegan) out.push('vegan');

  return out;
}

export function primaryCategory(r) {
  const cats = classifyRecipe(r);
  const main = cats.find((c) => c !== 'vegetarisch' && c !== 'vegan');
  if (main) return main;
  if (cats.includes('vegan')) return 'vegan';
  if (cats.includes('vegetarisch')) return 'vegetarisch';
  return '';
}

export function categoryCounts(recipes = []) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
  for (const r of recipes) {
    for (const id of classifyRecipe(r)) {
      if (id in counts) counts[id] += 1;
    }
  }
  return counts;
}

export function filterAndSortRecipes(recipes = [], { query = '', category = 'all', cuisine = 'all', sort = 'newest' } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const loc = locale();
  const filtered = recipes.filter((r) => {
    const cats = classifyRecipe(r);
    if (category && category !== 'all' && !cats.includes(category)) return false;
    const cuis = classifyCuisine(r);
    if (cuisine && cuisine !== 'all' && !cuis.includes(cuisine)) return false;
    if (!words.length) return true;
    const catLabels = cats.map((id) => categoryById(id)?.label || id).join(' ');
    const cuiLabels = cuis.map((id) => cuisineById(id)?.label || id).join(' ');
    const hay = plain([r.title, r.description, catLabels, cuiLabels, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(' '));
    return words.every((w) => hay.includes(w));
  });

  const sorted = [...filtered];
  if (sort === 'fast') {
    sorted.sort((a, b) => (a.totalMinutes || 9999) - (b.totalMinutes || 9999) || (a.title || '').localeCompare(b.title || '', loc));
  } else if (sort === 'az') {
    sorted.sort((a, b) => (a.title || '').localeCompare(b.title || '', loc));
  } else if (sort === 'ingredient') {
    sorted.sort((a, b) => {
      const ca = categoryById(primaryCategory(a))?.label || '\uffff';
      const cb = categoryById(primaryCategory(b))?.label || '\uffff';
      return ca.localeCompare(cb, loc) || (a.title || '').localeCompare(b.title || '', loc);
    });
  } else {
    sorted.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  return sorted;
}
