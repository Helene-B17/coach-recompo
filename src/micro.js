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
  ["sel", "Sel", "g", 6, "🧂", "max"],
];
const K = ["fe", "ca", "b12", "d", "mg", "zn", "o3", "fib", "sel"];
const R = (rx, ...v) => [rx, Object.fromEntries(K.map((k, i) => [k, v[i] || 0]))];

const REF = [
  // composite dishes first: their names often contain an ingredient ("dal … au lait de coco")
  R(/pizza/, 1.5, 200, .5, .2, 25, 1.5, .1, 2.5, 1.4),
  R(/quiche|tarte salee/, 1, 120, .5, .5, 15, 1, .1, 1, 1),
  R(/lasagne/, 1, 100, .4, .2, 20, 1.5, .1, 1.5, .8),
  R(/croque|sandwich|burger|panini/, 1.3, 150, .5, .2, 25, 1.3, .1, 2.5, 1.4),
  R(/\b(dahl|dal)\b|curry de lentilles/, 2, 30, 0, 0, 30, 1, .05, 4, .6),
  R(/pate a tartiner|nutella/, 2, 100, .1, 0, 60, 1, 0, 3, .1),
  R(/pate (brisee|feuilletee|sablee|a pizza)/, 1, 20, 0, 0, 15, .5, .05, 2, 1),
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
  R(/ricotta|mascarpone|cream cheese|fromage frais|carre frais|st moret/, .2, 100, .3, .2, 10, .5, .1, 0, .5),
  R(/cottage/, .1, 80, .5, 0, 8, .4, 0, 0, .9),
  R(/skyr/, .1, 110, .5, 0, 12, .5, 0, 0, .1),
  R(/fromage blanc|faisselle|petits? suisses?/, .1, 120, .4, .05, 11, .4, .02, 0, .1),
  R(/yaourt|yogourt|yoghourt|kefir/, .1, 140, .3, .05, 13, .6, .02, 0, .12),
  R(/^creme\b|creme (fraiche|liquide|epaisse)/, .1, 80, .2, .2, 8, .3, .1, 0, .1),
  R(/beurre de cacahuete|puree de cacahuete|beurre d.arachide/, 1.9, 50, 0, 0, 170, 3, .05, 8, .3),
  R(/beurre demi.sel/, 0, 15, .2, .8, 2, .1, .3, 0, 2),
  R(/beurre/, 0, 15, .2, .8, 2, .1, .3, 0, .05),
  R(/\blait\b|chocolat chaud/, .02, 120, .3, .03, 11, .4, .02, 0, .1),
  // eggs
  R(/oeuf|omelette/, 1.8, 55, 1.1, 2, 12, 1.3, .1, 0, .35),
  // fish (the three she eats, plus common ones)
  R(/saumon fume/, .5, 12, 3, 10, 28, .4, 1.8, 0, 3),
  R(/saumon/, .3, 10, 3.5, 8, 28, .4, 2.2, 0, .1),
  R(/maquereau/, 1, 15, 8, 7, 30, .6, 2.5, 0, .9),
  R(/thon/, 1, 12, 3, 3, 30, .7, .3, 0, .8),
  R(/sardine/, 2.5, 380, 9, 5, 40, 2, 1.8, 0, .9),
  R(/crevette|gambas/, .3, 60, 1.5, .1, 35, 1.2, .3, 0, 1.2),
  R(/cabillaud|colin|merlu|lieu|poisson blanc/, .2, 15, 1, 1, 28, .4, .2, 0, .2),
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
  R(/pates?.*complete|riz complet|boulgour|ble complet/, 1.1, 12, 0, 0, 40, 1, .02, 4, .01),
  R(/pates?.*(seche|crue)|spaghetti.*(sec|cru)|riz.*(sec|cru)/, 1.3, 20, 0, 0, 50, 1.3, .02, 3, .01),
  R(/pates?|spaghetti|tagliatelle|penne|fusilli|nouilles|macaroni|lasagnes? \(feuilles?\)/, .5, 7, 0, 0, 18, .5, .01, 1.8, .01),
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

const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’']/g, "'");
const cache = new Map();
// per 100 g, from the name; null when nothing is known
export function microRef(name) {
  const n = norm(name); if (cache.has(n)) return cache.get(n);
  const hit = REF.find(([rx]) => rx.test(n)), v = hit ? hit[1] : null;
  cache.set(n, v); return v;
}

// Open Food Facts nutriments (per 100 g, in grams) → our units; only what the product gives
const OFF = { fe: ["iron", 1e3], ca: ["calcium", 1e3], b12: ["vitamin-b12", 1e6], d: ["vitamin-d", 1e6], mg: ["magnesium", 1e3], zn: ["zinc", 1e3], o3: ["omega-3-fat", 1], fib: ["fiber", 1], sel: ["salt", 1] };
export function microOff(n) {
  const out = {};
  for (const [k, [key, f]] of Object.entries(OFF)) { const v = n?.[key + "_100g"]; if (v != null && v !== "" && isFinite(+v)) out[k] = Math.round(+v * f * 1000) / 1000; }
  return Object.keys(out).length ? out : null;
}
