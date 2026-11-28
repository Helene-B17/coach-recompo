// Reference data shipped with the app. No personal data here: the profile
// (InBody, weight, API key) lives only in the phone's storage.

const F = (id, name, portion, kcal, p, g, l, cat) => ({ id, name, portion, kcal, p, g, l, cat });
// Composed dishes copied once into "Mes plats" (editable there), not base foods.
const PDJ_RECIPE = "1 bol de lait demi-écrémé (250 ml), 1 c. à soupe de Poulain Grand Arôme, 1 c. à soupe de cacao Van Houten 100 %, 2 carrés de chocolat aux épices, 2 tranches de brioche La Boulangère, 30 g de pâte à tartiner U";
export const STARTER_DISHES = {
  pdj: { name: "Mon petit-déj habituel", portion: "bol de lait chocolaté + 2 tranches de brioche tartinées", kcal: 589, p: 17.4, g: 70, l: 26, serv: 1, recipe: PDJ_RECIPE },
  pdjw: { name: "Petit-déj habituel + whey", portion: "idem, avec 15 g de whey chocolat dans le lait", kcal: 647, p: 28.9, g: 71, l: 27, serv: 1, recipe: PDJ_RECIPE + ", 15 g de whey chocolat" },
};
export const FOODS = [
  F("lait", "Lait demi-écrémé", "bol 250 ml", 115, 8.3, 12, 4, "pdj"),
  F("poulain", "Poulain Grand Arôme", "1 c. à soupe (8 g)", 31, 0.4, 6.8, 0.2, "pdj"),
  F("vanh", "Cacao Van Houten 100 %", "1 c. à soupe (7 g)", 27, 1.4, 0.8, 1.5, "pdj"),
  F("chocep", "Chocolat aux épices", "2 carrés (10 g)", 54, 0.7, 5, 3.4, "pdj"),
  F("brioche", "Brioche La Boulangère", "1 tranche (28 g)", 100, 2.4, 14, 3.6, "pdj"),
  F("patetart", "Pâte à tartiner U", "pour 1 tranche (15 g)", 81, 0.9, 8.6, 4.8, "pdj"),
  F("avoine", "Flocons d'avoine", "40 g", 150, 5.2, 24, 2.8, "pdj"),
  F("whey", "Whey chocolat", "½ dose (15 g)", 58, 11.5, 1.2, 0.9, "prot"),
  F("oeufsb", "Œufs brouillés bien cuits", "2 œufs + noisette de beurre", 200, 13, 1, 16, "prot"),
  F("oeufdur", "Œuf dur", "1 œuf", 78, 6.3, 0.6, 5.3, "prot"),
  F("saumon", "Saumon (pavé cuit)", "125 g", 250, 25, 0, 16.5, "prot"),
  F("maquereau", "Maquereau en conserve", "100 g", 180, 17, 1.5, 12, "prot"),
  F("thon", "Thon au naturel", "boîte égouttée 100 g", 115, 26, 0, 1, "prot"),
  F("sardines", "Sardines à l'huile", "boîte égouttée 100 g", 200, 23, 0, 12, "prot"),
  F("crevettes", "Crevettes", "100 g", 90, 20, 0, 1, "prot"),
  F("jambon", "Jambon blanc", "2 tranches (80 g)", 90, 16, 0.8, 2.6, "prot"),
  F("poulet", "Blanc de poulet", "120 g cuit", 190, 37, 0, 4, "prot"),
  F("seitan", "Seitan (blé, sans soja)", "100 g", 120, 22, 5, 1.5, "prot"),
  F("skyr", "Skyr nature", "pot 150 g", 90, 15, 5.5, 0.3, "lait"),
  F("fblanc", "Fromage blanc 3 %", "100 g", 73, 7, 4, 3.2, "lait"),
  F("fblanc0", "Fromage blanc 0 %", "100 g", 47, 7.5, 3.8, 0.2, "lait"),
  F("cottage", "Cottage cheese", "100 g", 98, 11, 3.4, 4.3, "lait"),
  F("yaourt", "Yaourt nature", "pot 125 g", 60, 5, 6, 1.4, "lait"),
  F("emmental", "Emmental râpé", "20 g", 76, 5.8, 0, 5.9, "lait"),
  F("parmesan", "Parmesan", "15 g", 60, 5.4, 0, 4.2, "lait"),
  F("comte", "Comté", "30 g", 125, 8.4, 0, 10, "lait"),
  F("mozza", "Mozzarella", "½ boule (60 g)", 150, 11, 1, 11.5, "lait"),
  F("feta", "Feta", "30 g", 80, 4.5, 0.4, 6.7, "lait"),
  F("lentilles", "Lentilles cuites", "200 g", 230, 18, 34, 1, "leg"),
  F("dahl", "Dahl de lentilles corail", "assiette 300 g", 330, 17, 45, 8, "leg"),
  F("poischiches", "Pois chiches cuits", "150 g", 195, 10, 27, 3.8, "leg"),
  F("haricots", "Haricots rouges", "150 g", 165, 11, 22, 0.8, "leg"),
  F("houmous", "Houmous", "50 g", 150, 4, 6, 12, "leg"),
  F("pateslent", "Pâtes aux lentilles corail", "200 g cuites", 290, 21, 46, 2.4, "fec"),
  F("pates", "Pâtes", "200 g cuites", 300, 10.5, 60, 1.8, "fec"),
  F("riz", "Riz", "150 g cuit", 195, 4, 42, 0.4, "fec"),
  F("quinoa", "Quinoa", "150 g cuit", 180, 6.6, 32, 2.9, "fec"),
  F("pdt", "Pommes de terre", "200 g", 160, 4, 34, 0.2, "fec"),
  F("painc", "Pain complet", "1 tranche (35 g)", 85, 3.2, 15, 1, "fec"),
  F("baguette", "Baguette", "¼ (60 g)", 165, 5.5, 34, 0.8, "fec"),
  F("legumes", "Légumes cuits", "portion 200 g", 60, 3, 9, 0.5, "veg"),
  F("salade", "Salade verte + vinaigrette", "1 c. à soupe d'huile", 100, 1, 2, 10, "veg"),
  F("soupe", "Soupe de légumes", "bol 300 ml", 90, 3, 14, 2.5, "veg"),
  F("quichel", "Quiche lorraine", "1 part (150 g)", 400, 13, 25, 28, "plat"),
  F("quichev", "Quiche légumes-fromage", "1 part (150 g)", 360, 12, 24, 24, "plat"),
  F("pizza", "Pizza margherita", "½ pizza", 400, 16, 50, 14, "plat"),
  F("huile", "Huile d'olive", "1 c. à soupe", 90, 0, 0, 10, "gras"),
  F("beurre", "Beurre", "10 g", 75, 0, 0, 8.2, "gras"),
  F("creme", "Crème fraîche", "2 c. à soupe (30 g)", 90, 0.7, 1, 9, "gras"),
  F("banane", "Banane", "1 moyenne", 105, 1.3, 27, 0.4, "snack"),
  F("pomme", "Pomme", "1 moyenne", 80, 0.4, 19, 0.3, "snack"),
  F("compote", "Compote", "100 g", 70, 0.3, 16, 0.1, "snack"),
  F("amandes", "Amandes", "20 g (une poignée)", 120, 4.2, 1.8, 10.5, "snack"),
  F("cacahuete", "Beurre de cacahuète", "1 c. à soupe (15 g)", 92, 3.8, 2.4, 7.5, "snack"),
  F("chocnoir", "Chocolat noir", "2 carrés (10 g)", 55, 0.8, 3.5, 4.2, "snack"),
  F("biscuits", "Petits-beurre", "2 biscuits", 70, 1.2, 12, 2, "snack"),
  F("barreprot", "Barre protéinée", "1 barre (45 g)", 180, 15, 15, 6, "snack"),
  F("chips", "Chips", "30 g", 160, 2, 15, 10, "snack"),
  F("vin", "Vin", "verre 12 cl", 85, 0, 3, 0, "boisson"),
  F("biere", "Bière", "25 cl", 105, 1, 9, 0, "boisson"),
  F("soda", "Soda", "canette 33 cl", 140, 0, 35, 0, "boisson"),
];

export const CATS = [["recent", "Récents"], ["mes", "Mes plats"], ["prot", "Protéines"], ["lait", "Laitiers"], ["leg", "Légumineuses"], ["fec", "Féculents"], ["veg", "Légumes"], ["plat", "Plats"], ["pdj", "Petit-déj"], ["snack", "En-cas"], ["gras", "Gras"], ["boisson", "Boissons"]];
export const MEALS = [["pdj", "Petit-déjeuner"], ["dej", "Déjeuner"], ["gouter", "Goûter"], ["diner", "Dîner"]];

export const IDEAS = [
  ["whey", "Dans ton bol de lait chocolaté : le goût ne change presque pas."],
  ["skyr", "Avec des fruits rouges ou une cuillère de miel, en goûter."],
  ["cottage", "Sur une tartine de pain complet, ciboulette et poivre."],
  ["thon", "En rillettes : thon, fromage blanc, citron, sur du pain."],
  ["maquereau", "Sur du pain complet grillé, avec quelques radis."],
  ["pateslent", "À la place des pâtes classiques, même recette."],
  ["dahl", "Lentilles corail, lait de coco, curry : 20 min, se congèle."],
  ["oeufsb", "Bien cuits, avec un peu d'emmental fondu."],
  ["fblanc0", "Dans l'appareil à quiche à la place d'une partie de la crème."],
  ["seitan", "En émincé poêlé, façon poulet : c'est du blé, pas du soja."],
  ["saumon", "Au four 12 min avec citron et aneth."],
  ["parmesan", "Sur les pâtes, soupes et légumes rôtis."],
];

export const ACTS = [
  { id: "marche", name: "Marche", met: 3.5, mins: [10, 20, 30, 45], type: "cardio" },
  { id: "velo", name: "Vélo d'appartement", met: 5.5, mins: [10, 20, 30], type: "cardio" },
  { id: "aquatonic", name: "Aquatonic", met: 6.5, mins: [30, 45], type: "cardio" },
  { id: "danse", name: "Danse", met: 5, mins: [5, 10, 20], type: "cardio" },
  { id: "halteres", name: "Haltères", met: 3.5, mins: [5, 10, 15], type: "muscle" },
  { id: "menage", name: "Ménage actif", met: 3.3, mins: [15, 30], type: "cardio" },
];

const rep = (n, steps) => Array.from({ length: n }, () => steps).flat();
export const SESSIONS = [
  { id: "cafe", name: "Squats café", when: "Pendant que l'eau chauffe", type: "muscle", met: 5, steps: [["Squats lents (descends en 3 s)", 40], ["Repos", 20], ["Squats lents", 40], ["Repos", 20], ["Montées sur la pointe des pieds", 40]] },
  { id: "bras", name: "Bras 2 kg", when: "Haltères posés à côté du bureau", type: "muscle", met: 3.5, steps: [["Curl biceps", 45], ["Repos", 15], ["Développé épaules", 45], ["Repos", 15], ["Rowing penché, dos plat", 45], ["Repos", 15], ["Extensions triceps derrière la tête", 45], ["Repos", 15], ["Élévations latérales", 45]] },
  { id: "chanson", name: "Une chanson, une danse", when: "Entre deux réunions", type: "cardio", met: 5, steps: [["Mets ta chanson préférée et bouge", 210]] },
  { id: "dents", name: "Chaise du brossage", when: "Pendant le brossage de dents", type: "muscle", met: 3, steps: [["Chaise contre le mur (ou demi-squat)", 40], ["Montées sur pointes", 40], ["Chaise contre le mur", 40]] },
  { id: "bureau", name: "Fin de réunion", when: "Dès que tu raccroches", type: "muscle", met: 4, steps: [["Pompes contre le bureau", 40], ["Repos", 15], ["Assis-debout depuis ta chaise", 40], ["Repos", 15], ["Étirement : bras au ciel, dos long", 30]] },
  { id: "canape", name: "Gainage canapé", when: "Pendant un épisode", type: "muscle", met: 3.5, steps: [["Pont fessier", 40], ["Repos", 20], ["Planche sur les genoux", 30], ["Repos", 20], ["Dead bug : bras et jambe opposés", 40], ["Repos", 20], ["Superman allongée sur le ventre", 30]] },
  { id: "tv", name: "Jambes devant la TV", when: "Pendant la pub ou le générique", type: "muscle", met: 4, steps: [["Fentes alternées", 40], ["Repos", 20], ["Abductions allongée, côté gauche", 40], ["Abductions allongée, côté droit", 40], ["Repos", 20], ["Pompes inclinées sur le canapé", 30]] },
  { id: "escaliers", name: "Snack escaliers", when: "Si tu as des escaliers à portée", type: "cardio", met: 8, steps: [["Monte et descends à ton rythme", 60], ["Récupère", 30], ["Monte et descends", 60]] },
  { id: "velohiit", name: "Vélo fractionné doux", when: "Avec une série devant toi", type: "cardio", met: 6.5, steps: rep(5, [["Pédale vite", 30], ["Tranquille", 90]]) },
  { id: "digest", name: "Marche digestive", when: "Juste après le déjeuner", type: "cardio", met: 3.5, steps: [["Marche dehors ou dans l'appart", 600]] },
];
export const sessSec = s => s.steps.reduce((a, x) => a + x[1], 0);
export const REST_STEPS = new Set(["Repos", "Récupère", "Tranquille"]);

export const DEFAULTS = {
  weight: 60, bmr: 1300, factor: 1.35, deficit: 100, protPerKg: 1.6, fatPct: 30, actShare: 80, waterGoal: 8, waterShow: true, waterMl: 250,
  apiKey: "", prefs: "", inbody: null, theme: "light",
};
