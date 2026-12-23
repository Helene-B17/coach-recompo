// Vitamins, minerals and fibre: reference values per 100 g (close to the ANSES Ciqual table), found by
// the food's name. Order matters: the first pattern that matches wins, so specific names come first.
// Names are compared without accents and in lower case.

// fe: iron mg · ca: calcium mg · b12: vitamin B12 µg · d: vitamin D µg · mg: magnesium mg · zn: zinc mg
// o3: omega-3 g · fib: fibre g · sel: salt g
export const MICRO = [
  ["fe", "Fer", "mg", 11, "🩸"],
  ["ca", "Calcium", "mg", 950, "🦴"],
  ["mg", "Magnésium", "mg", 300, "✨"],
  ["zn", "Zinc", "mg", 9.3, "🛡️"],
  ["b12", "Vitamine B12", "µg", 4, "🔋"],
  ["d", "Vitamine D", "µg", 15, "☀️"],
  ["o3", "Oméga-3", "g", 2.5, "🐟"],
  ["fib", "Fibres", "g", 30, "🌾"],
  ["vc", "Vitamine C", "mg", 110, "🍊"],
  ["b9", "Folates (B9)", "µg", 330, "🥬"],
  ["iode", "Iode", "µg", 150, "🌊"],
  ["k", "Potassium", "mg", 3500, "🍌"],
  ["poly", "Polyphénols", "mg", 1000, "🫒", "rep"],
  ["sel", "Sel", "g", 6, "🧂", "max"],
];
const K = ["fe", "ca", "b12", "d", "mg", "zn", "o3", "fib", "sel"];
const R = (rx, ...v) => [rx, Object.fromEntries(K.map((k, i) => [k, v[i] || 0]))];

const REF = [
  // composite dishes first: their names often contain an ingredient ("dal … au lait de coco")
  R(/(?<!pate a )pizza/, 1.5, 200, .5, .2, 25, 1.5, .1, 2.5, 1.4),
  R(/quiche|tarte salee/, 1, 120, .5, .5, 15, 1, .1, 1, 1),
  R(/lasagne/, 1, 100, .4, .2, 20, 1.5, .1, 1.5, .8),
  R(/croque|sandwich|burger|panini/, 1.3, 150, .5, .2, 25, 1.3, .1, 2.5, 1.4),
  R(/\b(dahl|dal)\b|curry de lentilles/, 2, 30, 0, 0, 30, 1, .05, 4, .6),
  R(/pate a tartiner|nutella/, 2, 100, .1, 0, 60, 1, 0, 3, .1),
  R(/pate (brisee|feuilletee|sablee|a pizza)/, 1, 20, 0, 0, 15, .5, .05, 2, 1),
  // fermented foods and seaweed
  R(/choucroute|kimchi|lacto.?ferment|legumes? ferment|pickles? ferment/, .6, 30, 0, 0, 13, .2, 0, 2.5, 1.7),
  R(/\bmiso\b/, 2.5, 60, .1, 0, 40, 2.5, .3, 5, 12),
  R(/algues?|wakame|\bnori\b|kombu|dulse|laitue de mer/, 2, 150, 0, 0, 100, .4, .2, 4, 2),
  R(/spiruline/, 28, 120, 0, 0, 195, 2, .8, 4, 1),
  R(/kombucha|kvas/, 0, 2, 0, 0, 2, 0, 0, 0, 0),
  R(/\bsodas?\b|coca|limonade|orangina|schweppes|ice.?tea|boisson gazeuse/, 0, 3, 0, 0, 1, 0, 0, 0, .02),
  // drinks with nothing to count (known, so they don't lower the coverage)
  R(/^(eau|cafe|the|tisane|infusion)\b/, 0, 2, 0, 0, 3, 0, 0, 0, 0),
  R(/\b(vin|biere|cidre|champagne)\b/, .3, 8, 0, 0, 10, .1, 0, 0, .01),
  // plant milks and coconut before cow's milk
  R(/lait de coco|creme de coco/, 1.6, 15, 0, 0, 40, .6, 0, 0, .05),
  R(/(lait|boisson|yaourt|dessert|skyr)( vegetal)?( au| de| a la)? soja|soja .*(nature|vanille|chocolat)|alpro/, .4, 120, .38, .75, 15, .3, .2, .6, .1),
  R(/(lait|boisson).*(amande|avoine|riz)/, .2, 120, .38, .75, 8, .1, 0, .5, .1),
  // dairy
  R(/whey|proteine en poudre/, 1.5, 450, 1, 0, 150, 3, 0, 2, .5),
  R(/parmesan|parmigiano|grana/, .5, 1200, 1.5, .5, 45, 4, .3, 0, 1.6),
  R(/emmental|comte|gruyere|beaufort|cheddar|gouda|mimolette|tomme|raclette|fromage rape/, .3, 950, 2, .3, 38, 4.2, .3, 0, .8),
  R(/mozzarella|burrata/, .3, 450, 1, .2, 18, 2.5, .1, 0, .5),
  R(/feta/, .5, 450, 1, .3, 20, 3, .2, 0, 2.7),
  R(/camembert|brie|coulommiers/, .2, 400, 1.2, .3, 20, 2.5, .2, 0, 1.6),
  R(/chevre/, .5, 150, .3, .3, 15, .8, .1, 0, 1.2),
  R(/(?<!cordon )\bbleu\b|roquefort|fourme|gorgonzola/, .3, 600, 1, .3, 25, 2.5, .3, 0, 3),
  R(/ricotta|mascarpone|cream cheese|fromage frais|carre frais|st moret/, .2, 100, .3, .2, 10, .5, .1, 0, .5),
  R(/cottage/, .1, 80, .5, 0, 8, .4, 0, 0, .9),
  R(/skyr/, .1, 110, .5, 0, 12, .5, 0, 0, .1),
  R(/fromage blanc|faisselle|petits?.suisses?/, .1, 120, .4, .05, 11, .4, .02, 0, .1),
  R(/yaourt|yogourt|yoghourt|kefir/, .1, 140, .3, .05, 13, .6, .02, 0, .12),
  R(/^creme\b|creme (fraiche|liquide|epaisse)/, .1, 80, .2, .2, 8, .3, .1, 0, .1),
  R(/beurre de cacahuete|puree de cacahuete|beurre d.arachide/, 1.9, 50, 0, 0, 170, 3, .05, 8, .3),
  R(/beurre demi.sel/, 0, 15, .2, .8, 2, .1, .3, 0, 2),
  R(/beurre/, 0, 15, .2, .8, 2, .1, .3, 0, .05),
  R(/\blait\b|chocolat chaud/, .02, 120, .3, .03, 11, .4, .02, 0, .1),
  // eggs
  R(/oeuf|omelette/, 1.8, 55, 1.1, 2, 12, 1.3, .1, 0, .35),
  // plant patties before fish and meat ("galette / steak végétal")
  R(/(galette|steak|hache|nuggets?|boulettes?|saucisses?).*(vegeta|soja|tofu|lentille|pois)|vegetarien|veggie/, 2.5, 50, 0, 0, 40, 1, .3, 4, 1.2),
  // fish (the three she eats, plus common ones)
  R(/truite fumee/, .3, 20, 4, 8, 30, .5, 1, 0, 3),
  R(/truite/, .3, 20, 4, 10, 30, .5, 1, 0, .1),
  R(/harengs? (fumes?|saur|marines?)/, 1.1, 60, 13, 12, 32, .7, 1.5, 0, 3),
  R(/hareng/, 1.1, 60, 13, 15, 32, .7, 1.7, 0, .3),
  R(/anchois/, 3, 230, .9, 1, 60, 2.4, 1.5, 0, 8),
  R(/surimi/, .3, 15, .5, .3, 25, .3, .05, 0, 1.8),
  R(/\bmoules?\b/, 5, 35, 20, .5, 35, 2.5, .7, 0, .9),
  R(/huitres?/, 5, 90, 15, 8, 50, 40, .6, 0, 2),
  R(/saint.?jacques|noix de st.?jacques/, .5, 20, 1.5, 0, 40, 1.5, .3, 0, .6),
  R(/calamars?|encornets?|seiche|poulpe|chipirons?/, .7, 30, 1.3, 0, 35, 1.5, .5, 0, .4),
  R(/\bbar\b|loup de mer|dorade|daurade/, .3, 20, 2, 3, 35, .5, .7, 0, .2),
  R(/saumon fume/, .5, 12, 3, 10, 28, .4, 1.8, 0, 3),
  R(/saumon/, .3, 10, 3.5, 8, 28, .4, 2.2, 0, .1),
  R(/maquereau/, 1, 15, 8, 7, 30, .6, 2.5, 0, .9),
  R(/thon/, 1, 12, 3, 3, 30, .7, .3, 0, .8),
  R(/sardine/, 2.5, 380, 9, 5, 40, 2, 1.8, 0, .9),
  R(/crevette|gambas/, .3, 60, 1.5, .1, 35, 1.2, .3, 0, 1.2),
  R(/cabillaud|colin|merlu|lieu|merlan|eglefin|haddock|\bsole\b|limande|\bplie\b|\blotte\b|turbot|\braie\b|poisson blanc|poisson pane/, .2, 15, 1, 1, 28, .4, .2, 0, .2),
  // meat and cold cuts (after fish: "steak de thon")
  R(/jambon (cru|sec|de (parme|bayonne|serrano))|prosciutto|coppa|bresaola|viande des grisons/, 1, 10, .6, .5, 22, 2.5, .05, 0, 5),
  R(/jambon|blanc de (dinde|poulet) tranche/, .7, 8, .4, .4, 20, 1.8, .03, 0, 1.8),
  R(/lardons?|bacon|poitrine (fumee|de porc)/, .6, 8, .6, .5, 18, 2, .1, 0, 2.5),
  R(/saucisse|saucisson|chorizo|merguez|knack|chipolata/, 1, 15, 1, .5, 17, 2, .1, 0, 2),
  R(/cuisse de (poulet|dinde)|pilon|haut de cuisse/, 1, 12, .4, .2, 22, 2, .1, 0, .25),
  R(/poulet|volaille/, .5, 10, .3, .1, 30, .7, .03, 0, .15),
  R(/dinde/, .7, 10, .5, .2, 28, 1.5, .03, 0, .15),
  R(/\bporc\b|filet mignon/, .8, 8, .6, .5, 25, 2, .03, 0, .15),
  R(/steak|boeuf|\bveau\b|agneau|viande hachee/, 2.2, 10, 2.2, .2, 20, 5, .05, 0, .2),
  // soy and plant proteins
  R(/proteines? de soja|soja texture|pst/, 9, 250, 0, 0, 280, 4.5, .6, 17, .05),
  R(/tofu/, 2.5, 200, 0, 0, 50, 1.3, .5, 1, .02),
  R(/tempeh/, 2.7, 110, 0, 0, 80, 1.1, .2, 5, .02),
  R(/seitan/, 2, 40, 0, 0, 25, .8, 0, .6, 1),
  R(/edamame|feve de soja/, 2.3, 60, 0, 0, 60, 1.3, .4, 5, .1),
  R(/houmous|hummus/, 1.8, 40, 0, 0, 50, 1.2, .3, 5, .9),
  R(/falafel/, 3, 55, 0, 0, 80, 1.5, .1, 5, 1),
  // pulses: dry (raw) before cooked
  R(/pates? (aux|de) (lentilles|pois chiches)/, 2.5, 20, 0, 0, 40, 1.3, .05, 3.5, .02),
  R(/lentilles?.*(seche|crue|sec)|lentilles? corail(?!.*cuite)/, 7, 50, 0, 0, 100, 3.5, .1, 12, .02),
  R(/lentilles?/, 2.5, 18, 0, 0, 35, 1.2, .04, 5, .3),
  R(/pois chiches?.*(sec|crus?)/, 5.5, 110, 0, 0, 115, 3, .1, 15, .03),
  R(/pois chiches?/, 2, 45, 0, 0, 40, 1.3, .05, 6, .3),
  R(/haricots? (rouges?|blancs?|noirs?|coco|azuki|mungo|lingots?)|flageolet|feves?\b|pois casses?/, 2, 50, 0, 0, 40, 1, .1, 7, .3),
  // grains
  R(/flocons? d.avoine|avoine|porridge/, 4, 50, 0, 0, 130, 3.6, .1, 10, .01),
  R(/muesli|granola/, 3, 50, 0, 0, 90, 2, .1, 7, .2),
  R(/^cereales|corn.?flakes|petales? de (mais|ble)|cereales (du |de |pour )?petit.dej/, 5, 10, .5, 2, 15, .3, 0, 3, 1.2),
  R(/barres? (proteinee|de proteines|proteine)/, 2, 200, .5, 0, 60, 2, .1, 5, .6),
  R(/crozets?.*sarrasin|farine de sarrasin|sarrasin (cru|grains?|decortique)|kasha/, 2.2, 20, 0, 0, 100, 1.8, .05, 5, .02),
  R(/crozets?/, 1.3, 20, 0, 0, 50, 1.3, .02, 3, .02),
  R(/gnocchis?/, .5, 15, 0, 0, 20, .3, .02, 1.5, .9),
  R(/chapelure/, 1.5, 40, 0, 0, 30, .7, .05, 4, 1.3),
  R(/\bchips\b/, 1.3, 25, 0, 0, 55, .7, .1, 4, 1.3),
  R(/pates?.*complete|riz complet|boulgour|ble complet/, 1.1, 12, 0, 0, 40, 1, .02, 4, .01),
  R(/pates?.*(seche|crue)|spaghetti.*(sec|cru)|riz.*(sec|cru)/, 1.3, 20, 0, 0, 50, 1.3, .02, 3, .01),
  R(/pates?|spaghetti|tagliatelle|penne|fusilli|nouilles|macaroni|coquillettes?|lasagnes? \(feuilles?\)/, .5, 7, 0, 0, 18, .5, .01, 1.8, .01),
  R(/quinoa/, 1.5, 17, 0, 0, 64, 1.1, .09, 2.8, .01),
  R(/riz|semoule|couscous|polenta/, .3, 5, 0, 0, 12, .5, .01, .8, .01),
  R(/pain (complet|aux cereales|de seigle|integral)|pain suedois|wasa/, 2, 40, 0, 0, 70, 1.6, .05, 7, 1.2),
  R(/brioche|viennoiserie|croissant|pain au chocolat/, 1, 50, .2, .2, 20, .6, .1, 2, .9),
  R(/pain|baguette|biscotte|tortilla|wrap|pita/, 1, 25, 0, 0, 25, .7, .02, 3, 1.3),
  R(/farine/, 1, 15, 0, 0, 25, .7, .02, 3, 0),
  R(/pommes? de terre|^puree$|frites/, .4, 7, 0, 0, 22, .3, .01, 1.8, .02),
  R(/patate douce/, .6, 30, 0, 0, 25, .3, .01, 3, .05),
  // nuts and seeds (before "courge", "noix de coco"…)
  R(/graines? de courge|pepites? de courge/, 8.8, 46, 0, 0, 590, 7.8, .1, 6, .02),
  R(/graines? de chia|chia/, 7.7, 630, 0, 0, 335, 4.6, 17.8, 34, .03),
  R(/graines? de lin|\blin\b/, 5.7, 255, 0, 0, 392, 4.3, 22.8, 27, .08),
  R(/graines? de tournesol/, 5.2, 78, 0, 0, 325, 5, .07, 8.6, .02),
  R(/chanvre/, 8, 70, 0, 0, 700, 10, 8.7, 4, .01),
  R(/sesame|tahin|tahini/, 8, 250, 0, 0, 350, 7, .4, 9, .05),
  R(/germ(e|ee|es|ees)\b|graines? a germer|alfalfa|luzerne/, 1, 30, 0, 0, 27, .9, .2, 2, .02),
  R(/amande/, 3.7, 270, 0, 0, 270, 3.1, 0, 12, .01),
  R(/noix de cajou|cajou/, 6.7, 37, 0, 0, 292, 5.8, .1, 3.3, .03),
  R(/noisette/, 4.7, 114, 0, 0, 163, 2.5, .1, 10, .01),
  R(/pistache/, 3.9, 105, 0, 0, 121, 2.2, .2, 10, .02),
  R(/cacahuete|arachide/, 2, 60, 0, 0, 170, 3, .05, 8, .3),
  R(/noix de coco|coco rape/, 3.3, 26, 0, 0, 90, 2, 0, 16, .05),
  R(/noix/, 2.9, 98, 0, 0, 158, 3.1, 9, 6.7, .01),
  // oils
  R(/huile de (colza|noix)/, 0, 0, 0, 0, 0, 0, 9.5, 0, 0),
  R(/huile de lin/, 0, 0, 0, 0, 0, 0, 53, 0, 0),
  R(/huile|vinaigrette/, 0, 0, 0, 0, 0, 0, .7, 0, 0),
  // vegetables
  R(/epinard/, 2.1, 100, 0, 0, 60, .5, .1, 2.5, .1),
  R(/chou kale|kale/, 1.5, 150, 0, 0, 33, .4, .2, 3.6, .05),
  R(/brocoli/, .7, 45, 0, 0, 20, .4, .1, 2.6, .03),
  R(/chou|bruxelles/, .4, 40, 0, 0, 15, .3, .05, 2.5, .03),
  R(/champignon/, .4, 5, .04, .2, 10, .5, 0, 1.3, .02),
  R(/haricots? verts?|petits? pois|pois gourmands?/, 1, 35, 0, 0, 25, .5, .05, 4, .02),
  R(/carotte/, .3, 30, 0, 0, 12, .2, 0, 2.7, .1),
  R(/tomate|passata/, .4, 10, 0, 0, 11, .2, 0, 1.2, .05),
  R(/oignon|echalote/, .2, 25, 0, 0, 10, .2, 0, 1.7, .01),
  R(/\bail\b/, 1.5, 180, 0, 0, 25, 1.1, 0, 2, .05),
  R(/poireau/, 1, 50, 0, 0, 15, .2, .05, 2.5, .03),
  R(/endive|chicon/, .2, 20, 0, 0, 10, .2, .02, 1.3, .01),
  R(/courgette|concombre|aubergine|poivron|celeri|fenouil|radis|navet|betterave|asperge|artichaut|potiron|courge|butternut|chou.fleur/, .4, 20, 0, 0, 14, .3, .02, 1.8, .04),
  R(/avocat/, .5, 12, 0, 0, 29, .6, .1, 6.7, .01),
  R(/\bmais\b/, .5, 5, 0, 0, 30, .6, .02, 2.5, .3),
  R(/salade|laitue|mache|roquette|cresson|mesclun/, 1, 35, 0, 0, 12, .3, .1, 1.5, .02),
  R(/ratatouille|poelee|legumes/, .5, 25, 0, 0, 15, .3, .03, 2.2, .3),
  R(/soupe|veloute|potage|gaspacho/, .4, 15, 0, 0, 8, .2, .02, 1, .6),
  R(/^(herbes|persil|coriandre|basilic|ciboulette|menthe|aneth)/, 3, 150, 0, 0, 40, .8, .1, 3, .05),
  R(/^(gingembre|curcuma|cumin|curry|paprika|cannelle|epices?)( en poudre| moulue?)?$/, 10, 300, 0, 0, 200, 3, 0, 20, .1),
  R(/^gingembre/, .6, 16, 0, 0, 43, .3, 0, 2, .01),
  // fruit
  R(/fruits? secs?|abricots? secs?|figues? seches?|dattes?|raisins? secs?|pruneaux?/, 2.5, 60, 0, 0, 40, .4, .01, 7, .03),
  R(/framboise|mure|myrtille|cassis|fruits? rouges?|groseille/, .7, 25, 0, 0, 20, .4, .1, 6, 0),
  R(/banane/, .3, 5, 0, 0, 30, .2, .03, 2.6, 0),
  R(/figues?/, .4, 35, 0, 0, 17, .2, 0, 3, 0),
  R(/orange|clementine|mandarine|pamplemousse|citron/, .1, 40, 0, 0, 10, .1, 0, 2, 0),
  R(/kiwi/, .3, 35, 0, 0, 17, .1, .04, 3, 0),
  R(/compote/, .2, 5, 0, 0, 3, .1, 0, 1.5, 0),
  R(/jus/, .2, 10, 0, 0, 10, .1, 0, .2, 0),
  R(/pomme|poire|peche|abricot|prune|cerise|fraise|melon|pasteque|ananas|mangue|raisin|nectarine|fruit/, .3, 10, 0, 0, 9, .1, .01, 2, 0),
  // sweet things
  R(/cacao (en poudre )?(100|non sucre|pur)|van houten/, 20, 130, 0, 0, 500, 6.5, 0, 30, .05),
  R(/chocolat noir|chocolat (70|80|85|90)/, 11, 60, 0, 0, 200, 3, 0, 10, .02),
  R(/poulain|chocolat en poudre|nesquik|banania/, 3, 30, 0, 0, 100, 1.3, 0, 6, .05),
  R(/chocolat/, 2, 200, .4, 0, 60, 1.5, 0, 2, .2),
  R(/miel|sucre|sirop|confiture|gelee|caramel/, .3, 3, 0, 0, 2, .1, 0, .5, .02),
  R(/biscuit|gateau|cookie|madeleine|quatre.quarts|crepe|gaufre/, 1.2, 50, .2, .3, 20, .5, .1, 2, .7),
  // condiments
  R(/sauce soja|tamari/, 1.5, 20, 0, 0, 40, .4, 0, .8, 14),
  R(/bouillon/, .1, 5, 0, 0, 2, 0, 0, 0, 1),
  R(/moutarde/, 1.5, 60, 0, 0, 50, .7, .4, 3, 6),
  R(/pesto/, 1, 300, .3, 0, 40, 1, .3, 2, 2),
  R(/olives?/, .5, 50, 0, 0, 10, .2, .05, 3, 3),
  R(/cornichons?|capres/, .4, 20, 0, 0, 7, .1, 0, 1.2, 2.2),
  R(/ketchup|mayonnaise/, .4, 15, .2, .2, 10, .2, .8, .5, 2),
  R(/^sel\b|fleur de sel/, 0, 20, 0, 0, 0, 0, 0, 0, 99),
  R(/vinaigre|poivre|levure/, .5, 10, 0, 0, 10, .1, 0, 0, 0),
];

// vitamin C mg · folates µg · iodine µg · potassium mg · polyphenols mg (Phenol-Explorer), per 100 g, by the same kind of names.
// Kept apart from the table above; a name it doesn't know gets 0 for these.
const K2 = ["vc", "b9", "iode", "k", "poly"];
const X = (rx, ...v) => [rx, Object.fromEntries(K2.map((k, i) => [k, v[i] || 0]))];
const REF2 = [
  X(/(?<!pate a )pizza/, 3, 25, 10, 200, 20), X(/quiche|tarte salee/, 1, 20, 15, 150, 5), X(/lasagne/, 3, 15, 8, 200, 10),
  X(/croque|sandwich|burger|panini/, 1, 30, 8, 180, 10), X(/\b(dahl|dal)\b|curry de lentilles/, 2, 60, 2, 300, 50),
  X(/pate a tartiner|nutella/, 0, 10, 5, 400, 150), X(/pate (brisee|feuilletee|sablee|a pizza)/, 0, 10, 2, 100, 5),
  X(/choucroute|kimchi|lacto.?ferment|legumes? ferment|pickles? ferment/, 15, 25, 2, 170, 20), X(/\bmiso\b/, 0, 20, 5, 200, 60),
  X(/algues?|wakame|\bnori\b|kombu|dulse|laitue de mer/, 5, 150, 2000, 500, 50), X(/spiruline/, 10, 95, 0, 1360, 150), X(/kombucha|kvas/, 0, 0, 0, 10, 30),
  X(/\bsodas?\b|coca|limonade|orangina|schweppes|ice.?tea|boisson gazeuse/, 0, 0, 0, 5, 0),
  X(/^cafe\b/, 0, 0, 0, 90, 200), X(/^the\b|the vert|the noir|matcha/, 0, 5, 0, 20, 100), X(/^(tisane|infusion)\b/, 0, 0, 0, 10, 30),
  X(/\bvin\b/, 0, 1, 0, 100, 100), X(/\bbiere\b/, 0, 6, 0, 30, 15), X(/\bcidre\b/, 0, 0, 0, 70, 50),
  X(/lait de coco|creme de coco/, 1, 15, 1, 220, 5),
  X(/(lait|boisson|yaourt|dessert|skyr)( vegetal)?( au| de| a la)? soja|soja .*(nature|vanille|chocolat)|alpro/, 0, 10, 2, 120, 20),
  X(/(lait|boisson).*(amande|avoine|riz)/, 0, 3, 1, 40, 2),
  X(/whey|proteine en poudre/, 0, 10, 30, 500, 0), X(/parmesan|parmigiano|grana/, 0, 10, 30, 100, 0),
  X(/emmental|comte|gruyere|beaufort|cheddar|gouda|mimolette|tomme|raclette|fromage rape|mozzarella|burrata/, 0, 10, 25, 90, 0),
  X(/feta|chevre/, 0, 30, 20, 120, 0), X(/(?<!cordon )\bbleu\b|roquefort|fourme|gorgonzola/, 0, 50, 30, 100, 0), X(/camembert|brie|coulommiers/, 0, 60, 20, 150, 0),
  X(/ricotta|mascarpone|cream cheese|fromage frais|carre frais|st moret|cottage/, 0, 12, 15, 100, 0),
  X(/skyr|fromage blanc|faisselle|petits?.suisses?|yaourt|yogourt|yoghourt|kefir/, 1, 10, 30, 160, 0),
  X(/^creme\b|creme (fraiche|liquide|epaisse)/, 1, 5, 15, 100, 0),
  X(/beurre de cacahuete|puree de cacahuete|beurre d.arachide/, 0, 90, 2, 650, 100), X(/beurre/, 0, 3, 5, 20, 0),
  X(/\blait\b|chocolat chaud/, 1, 5, 30, 150, 5), X(/oeuf|omelette/, 0, 50, 30, 130, 0),
  X(/(galette|steak|hache|nuggets?|boulettes?|saucisses?).*(vegeta|soja|tofu|lentille|pois)|vegetarien|veggie/, 0, 30, 2, 300, 50),
  X(/truite/, 0, 15, 15, 400, 0), X(/hareng/, 0, 10, 40, 330, 0), X(/anchois/, 0, 10, 50, 500, 0), X(/surimi/, 0, 2, 20, 80, 0),
  X(/\bmoules?\b/, 8, 70, 140, 300, 0), X(/huitres?/, 4, 15, 100, 150, 0), X(/saint.?jacques|noix de st.?jacques/, 0, 15, 90, 300, 0),
  X(/calamars?|encornets?|seiche|poulpe|chipirons?/, 4, 5, 60, 250, 0), X(/\bbar\b|loup de mer|dorade|daurade/, 0, 10, 40, 350, 0),
  X(/saumon/, 0, 15, 25, 380, 0), X(/maquereau/, 0, 5, 50, 350, 0), X(/thon/, 0, 5, 30, 250, 0), X(/sardine/, 0, 10, 40, 400, 0),
  X(/crevette|gambas/, 0, 5, 100, 200, 0), X(/cabillaud|colin|merlu|lieu|merlan|eglefin|haddock|\bsole\b|limande|\bplie\b|\blotte\b|turbot|\braie\b|poisson blanc|poisson pane/, 1, 15, 150, 350, 0),
  X(/jambon|prosciutto|coppa|bresaola|viande des grisons|lardons?|bacon|poitrine (fumee|de porc)|saucisse|saucisson|chorizo|merguez|knack|chipolata/, 0, 3, 5, 280, 0),
  X(/poulet|volaille|dinde|pilon|\bporc\b|filet mignon|steak|boeuf|\bveau\b|agneau|viande hachee/, 0, 7, 5, 330, 0),
  X(/proteines? de soja|soja texture|pst/, 0, 300, 5, 2300, 450), X(/tofu/, 0, 30, 2, 150, 30), X(/tempeh/, 0, 25, 2, 400, 40),
  X(/seitan/, 0, 10, 1, 100, 5), X(/edamame|feve de soja/, 6, 300, 1, 450, 50), X(/houmous|hummus/, 0, 60, 2, 230, 30), X(/falafel/, 1, 100, 2, 580, 30),
  X(/pates? (aux|de) (lentilles|pois chiches)/, 0, 150, 1, 700, 80), X(/lentilles?.*(seche|crue|sec)|lentilles? corail(?!.*cuite)/, 4, 180, 2, 680, 150),
  X(/lentilles?/, 1, 60, 1, 300, 60), X(/pois chiches?.*(sec|crus?)/, 4, 550, 2, 870, 100), X(/pois chiches?/, 1, 170, 1, 300, 40),
  X(/haricots? (rouges?|blancs?|noirs?|coco|azuki|mungo|lingots?)|flageolet|feves?\b|pois casses?/, 1, 100, 1, 400, 80),
  X(/flocons? d.avoine|avoine|porridge/, 0, 50, 2, 400, 30), X(/muesli|granola/, 1, 40, 2, 400, 40),
  X(/^cereales|corn.?flakes|petales? de (mais|ble)|cereales (du |de |pour )?petit.dej/, 0, 50, 2, 100, 20), X(/barres? (proteinee|de proteines|proteine)/, 0, 30, 20, 300, 50),
  X(/crozets?.*sarrasin|farine de sarrasin|sarrasin (cru|grains?|decortique)|kasha/, 0, 30, 1, 350, 150), X(/crozets?/, 0, 20, 2, 200, 10),
  X(/gnocchis?/, 4, 10, 1, 250, 20), X(/chapelure/, 0, 30, 3, 200, 10), X(/\bchips\b/, 15, 20, 1, 1200, 50),
  X(/pates?.*complete|riz complet|boulgour|ble complet/, 0, 10, 1, 90, 20), X(/pates?.*(seche|crue)|spaghetti.*(sec|cru)|riz.*(sec|cru)/, 0, 20, 2, 200, 10),
  X(/quinoa/, 0, 40, 1, 170, 30), X(/pates?|spaghetti|tagliatelle|penne|fusilli|nouilles|macaroni|coquillettes?/, 0, 7, 0, 50, 5), X(/riz|semoule|couscous|polenta/, 0, 6, 1, 50, 2),
  X(/pain (complet|aux cereales|de seigle|integral)|pain suedois|wasa/, 0, 50, 3, 250, 40), X(/brioche|viennoiserie|croissant|pain au chocolat/, 0, 20, 5, 120, 5),
  X(/pain|baguette|biscotte|tortilla|wrap|pita/, 0, 30, 3, 130, 10), X(/farine/, 0, 20, 1, 120, 5),
  X(/pommes? de terre|^puree$|frites/, 10, 15, 1, 400, 30), X(/patate douce/, 15, 10, 1, 350, 30),
  X(/graines? de courge|pepites? de courge/, 2, 60, 1, 800, 20), X(/graines? de chia|chia/, 2, 50, 1, 400, 90), X(/graines? de lin|\blin\b/, 1, 90, 1, 800, 1500),
  X(/graines? de tournesol/, 1, 230, 1, 650, 200), X(/chanvre/, 0, 110, 1, 1200, 50), X(/sesame|tahin|tahini/, 0, 100, 1, 470, 150),
  X(/germ(e|ee|es|ees)\b|germ.?line|graines? a germer|alfalfa|luzerne|pousses? de/, 15, 60, 1, 150, 50),
  X(/amande/, 0, 50, 2, 730, 190), X(/noix de cajou|cajou/, 0, 25, 10, 660, 40), X(/noisette/, 6, 110, 2, 680, 500), X(/pistache/, 5, 50, 1, 1000, 170),
  X(/cacahuete|arachide/, 0, 110, 2, 700, 90), X(/noix de coco|coco rape/, 3, 25, 1, 350, 20), X(/noix/, 1, 90, 3, 450, 1500),
  X(/huile d.olive/, 0, 0, 0, 0, 60), X(/huile|vinaigrette/, 0, 0, 0, 0, 5),
  X(/epinard/, 25, 150, 10, 450, 50), X(/chou kale|kale/, 60, 140, 5, 450, 150), X(/brocoli/, 60, 100, 2, 300, 40), X(/chou rouge/, 50, 25, 2, 250, 200),
  X(/chou|bruxelles/, 40, 40, 2, 250, 50), X(/champignon/, 2, 20, 5, 350, 15), X(/haricots? verts?|petits? pois|pois gourmands?/, 10, 40, 1, 200, 30),
  X(/carotte/, 5, 15, 2, 300, 15), X(/tomate|passata/, 15, 20, 1, 240, 15), X(/oignon|echalote/, 6, 20, 2, 150, 80), X(/\bail\b/, 15, 3, 2, 450, 50),
  X(/poireau/, 10, 60, 2, 180, 30), X(/artichaut/, 8, 50, 2, 350, 260), X(/radis/, 20, 25, 2, 230, 30), X(/poivron/, 120, 30, 1, 200, 40),
  X(/courgette|concombre|aubergine|celeri|fenouil|navet|betterave|asperge|potiron|courge|butternut|chou.fleur/, 12, 35, 2, 250, 30),
  X(/avocat/, 9, 80, 1, 480, 10), X(/\bmais\b/, 5, 40, 1, 250, 20), X(/roquette|cresson/, 40, 100, 2, 350, 60),
  X(/endive|chicon/, 3, 35, 1, 200, 30), X(/salade|laitue|mache|mesclun/, 12, 80, 2, 300, 40), X(/ratatouille|poelee|legumes/, 15, 25, 1, 250, 30), X(/soupe|veloute|potage|gaspacho/, 5, 15, 2, 180, 15),
  X(/^(herbes|persil|coriandre|basilic|ciboulette|menthe|aneth)/, 100, 150, 3, 550, 300),
  X(/^(gingembre|curcuma|cumin|curry|paprika|cannelle|epices?)( en poudre| moulue?)?$/, 5, 50, 10, 1500, 1500), X(/^gingembre/, 5, 11, 1, 415, 150),
  X(/pruneaux?/, 1, 4, 1, 730, 1200), X(/fruits? secs?|abricots? secs?|figues? seches?|dattes?|raisins? secs?/, 1, 10, 1, 800, 200),
  X(/cassis/, 180, 10, 1, 320, 750), X(/myrtille/, 10, 6, 1, 80, 560), X(/framboise|mure|fruits? rouges?|groseille/, 30, 25, 1, 170, 250),
  X(/banane/, 10, 20, 1, 360, 10), X(/figues?/, 2, 6, 1, 230, 100), X(/orange|clementine|mandarine|pamplemousse|citron/, 50, 30, 1, 170, 50), X(/kiwi/, 80, 35, 1, 300, 30),
  X(/compote/, 2, 3, 1, 100, 50), X(/jus/, 30, 20, 1, 180, 30), X(/fraise/, 60, 60, 1, 150, 235), X(/cerise/, 7, 4, 1, 220, 270), X(/prune/, 5, 5, 1, 160, 380),
  X(/pomme|poire/, 5, 5, 1, 120, 140), X(/peche|abricot|melon|pasteque|ananas|mangue|raisin|nectarine|fruit/, 15, 10, 1, 170, 80),
  X(/cacao (en poudre )?(100|non sucre|pur)|van houten/, 0, 30, 5, 1500, 3400), X(/chocolat noir|chocolat (70|80|85|90)/, 0, 10, 5, 700, 1660),
  X(/poulain|chocolat en poudre|nesquik|banania/, 0, 10, 5, 400, 300), X(/chocolat/, 0, 10, 10, 400, 240),
  X(/miel|sucre|sirop|confiture|gelee|caramel/, 0, 1, 1, 30, 5), X(/biscuit|gateau|cookie|madeleine|quatre.quarts|crepe|gaufre/, 0, 15, 10, 120, 10),
  X(/sauce soja|tamari/, 0, 15, 2, 400, 80), X(/bouillon/, 0, 1, 5, 50, 0), X(/moutarde/, 0, 10, 5, 140, 50), X(/pesto/, 2, 20, 5, 200, 40),
  X(/olives?/, 1, 2, 1, 50, 150), X(/cornichons?|capres/, 2, 1, 2, 30, 5), X(/ketchup|mayonnaise/, 4, 5, 10, 250, 10), X(/vinaigre|poivre|levure/, 0, 40, 1, 100, 20),
];

const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’']/g, "'");
const cache = new Map();
// per 100 g, from the name; null when nothing is known
export function microRef(name) {
  const n = norm(name); if (cache.has(n)) return cache.get(n);
  const hit = REF.find(([rx]) => rx.test(n)), x = REF2.find(([rx]) => rx.test(n));
  const v = hit ? { ...Object.fromEntries(K2.map(k => [k, 0])), ...(x ? x[1] : {}), ...hit[1] } : null;
  cache.set(n, v); return v;
}

// Open Food Facts nutriments (per 100 g, in grams) → our units; only what the product gives
const OFF = { fe: ["iron", 1e3], ca: ["calcium", 1e3], b12: ["vitamin-b12", 1e6], d: ["vitamin-d", 1e6], mg: ["magnesium", 1e3], zn: ["zinc", 1e3], o3: ["omega-3-fat", 1], fib: ["fiber", 1], sel: ["salt", 1], vc: ["vitamin-c", 1e3], b9: ["vitamin-b9", 1e6], iode: ["iodine", 1e6], k: ["potassium", 1e3] };
export function microOff(n) {
  const out = {};
  for (const [k, [key, f]] of Object.entries(OFF)) { const v = n?.[key + "_100g"]; if (v != null && v !== "" && isFinite(+v)) out[k] = Math.round(+v * f * 1000) / 1000; }
  return Object.keys(out).length ? out : null;
}

// plants for the diversity count (each kind once over the period); herbs and spices count as a quarter
const P = (rx, key, q = 1) => ({ rx, key, q });
const PLANTS = [
  P(/huile d.olive|olives?/, "olive"), P(/huile de colza/, "colza"), P(/huile de (noix|lin|sesame)/, "huile"),
  P(/tomate|passata|coulis|ketchup|gaspacho/, "tomate"), P(/carotte/, "carotte"), P(/courgette/, "courgette"), P(/aubergine/, "aubergine"), P(/poivron/, "poivron"),
  P(/concombre|cornichon/, "concombre"), P(/epinard/, "épinard"), P(/kale/, "chou kale"), P(/brocoli/, "brocoli"), P(/chou.fleur/, "chou-fleur"), P(/bruxelles/, "chou de Bruxelles"),
  P(/choucroute|chou/, "chou"), P(/champignon/, "champignon"), P(/poireau/, "poireau"), P(/oignon/, "oignon"), P(/echalote/, "échalote"), P(/\bail\b/, "ail", .25),
  P(/haricots? verts?/, "haricot vert"), P(/petits? pois|pois gourmands?/, "petit pois"), P(/betterave/, "betterave"), P(/celeri/, "céleri"), P(/fenouil/, "fenouil"),
  P(/radis/, "radis"), P(/navet/, "navet"), P(/asperge/, "asperge"), P(/artichaut/, "artichaut"), P(/potiron|courge(?! .*graines)|butternut|potimarron/, "courge"),
  P(/avocat/, "avocat"), P(/\bmais\b/, "maïs"), P(/roquette/, "roquette"), P(/cresson/, "cresson"), P(/mache/, "mâche"), P(/salade|laitue|mesclun|endive/, "salade"),
  P(/patate douce/, "patate douce"), P(/pommes? de terre|frites|^puree$/, "pomme de terre"), P(/algues?|wakame|nori|kombu|spiruline/, "algue"),
  P(/germ(e|ee|es|ees)\b|germ.?line|alfalfa|luzerne|pousses? de/, "graines germées"),
  P(/lentilles?/, "lentille"), P(/pois chiches?|houmous|hummus|falafel/, "pois chiche"), P(/soja|tofu|tempeh|edamame|miso|pst\b|alpro/, "soja"),
  P(/haricots? (rouges?|blancs?|noirs?|coco|azuki|mungo|lingots?)|flageolet/, "haricot sec"), P(/feves?\b/, "fève"), P(/pois casses?/, "pois cassé"),
  P(/avoine|porridge|muesli|granola/, "avoine"), P(/quinoa/, "quinoa"), P(/sarrasin/, "sarrasin"), P(/riz/, "riz"), P(/seigle/, "seigle"),
  P(/pates?|spaghetti|tagliatelle|penne|fusilli|macaroni|coquillettes?|semoule|couscous|boulgour|\bble\b|pain|baguette|farine|seitan|wrap|tortilla|biscotte/, "blé"),
  P(/polenta/, "maïs"), P(/graines? de courge|pepites? de courge/, "graines de courge"), P(/chia/, "chia"), P(/graines? de lin|\blin\b/, "lin"),
  P(/tournesol/, "tournesol"), P(/chanvre/, "chanvre"), P(/sesame|tahin/, "sésame"), P(/amande/, "amande"), P(/cajou/, "cajou"), P(/noisette/, "noisette"),
  P(/pistache/, "pistache"), P(/cacahuete|arachide/, "cacahuète"), P(/coco/, "coco"), P(/noix/, "noix"),
  P(/framboise/, "framboise"), P(/myrtille/, "myrtille"), P(/fraise/, "fraise"), P(/cassis/, "cassis"), P(/mure/, "mûre"), P(/groseille/, "groseille"), P(/fruits? rouges?/, "fruits rouges"),
  P(/banane/, "banane"), P(/orange/, "orange"), P(/clementine|mandarine/, "clémentine"), P(/pamplemousse/, "pamplemousse"), P(/citron/, "citron"), P(/kiwi/, "kiwi"),
  P(/pomme(?! de terre)/, "pomme"), P(/poire/, "poire"), P(/peche|nectarine/, "pêche"), P(/abricot/, "abricot"), P(/pruneau|prune/, "prune"), P(/cerise/, "cerise"),
  P(/melon/, "melon"), P(/pasteque/, "pastèque"), P(/ananas/, "ananas"), P(/mangue/, "mangue"), P(/raisin/, "raisin"), P(/datte/, "datte"), P(/figue/, "figue"),
  P(/cacao|chocolat|poulain|nesquik|banania|nutella|pate a tartiner/, "cacao"), P(/^cafe\b/, "café"), P(/^the\b|the vert|matcha/, "thé"),
  P(/gingembre/, "gingembre", .25), P(/curcuma/, "curcuma", .25), P(/cumin/, "cumin", .25), P(/paprika/, "paprika", .25), P(/cannelle/, "cannelle", .25),
  P(/curry/, "curry", .25), P(/poivre/, "poivre", .25), P(/persil/, "persil", .25), P(/coriandre/, "coriandre", .25), P(/basilic|pesto/, "basilic", .25),
  P(/ciboulette/, "ciboulette", .25), P(/menthe/, "menthe", .25), P(/aneth/, "aneth", .25), P(/thym|romarin|herbes de provence/, "thym", .25), P(/moutarde/, "moutarde", .25),
];
// the plants a food name brings (a dish name can name several: "salade de lentilles aux carottes")
export function plantsOf(name) {
  const n = norm(name); if (/^(eau|tisane|infusion)\b|whey|proteine en poudre|sel\b/.test(n)) return [];
  const sprout = PLANTS.find(p => p.key === "graines germées"); if (sprout.rx.test(n) && !/soja|mungo/.test(n)) return [sprout]; // "(alfalfa, radis, brocoli…)" names the seeds, not vegetables
  const out = [], seen = new Set();
  for (const p of PLANTS) if (p.rx.test(n) && !seen.has(p.key)) { seen.add(p.key); out.push(p); }
  return out;
}
// fermented foods that still carry live cultures (not bread, not cooked tempeh, not aged cheese)
export const isFermented = name => /yaourt|yogourt|yoghourt|kefir|skyr|fromage blanc|faisselle|petits?.suisses?|choucroute|kimchi|lacto.?ferment|legumes? ferment|pickles? ferment|\bmiso\b|kombucha|kvas|natto/.test(norm(name)) && !/\bcuit|gateau|biscuit/.test(norm(name));
// polyphenols per 100 g from the name alone (null when unknown)
export function polyOf(name) { const n = norm(name), x = REF2.find(([rx]) => rx.test(n)); return x ? x[1].poly : null; }
// one nutrient per 100 g from the name alone (0 when unknown)
export function microVal(name, k) { const r = microRef(name); if (r) return r[k] || 0; const n = norm(name), x = REF2.find(([rx]) => rx.test(n)); return x ? x[1][k] || 0 : 0; }
