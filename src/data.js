// Reference data shipped with the app. No personal data here: the profile
// (InBody, weight, API key) lives only in the phone's storage.

// fv = portions of fruit & vegetables (PNNS: 1 portion = 80-100 g; potatoes and pulses don't count).
const F = (id, name, portion, kcal, p, g, l, cat, fv = 0) => ({ id, name, portion, kcal, p, g, l, cat, fv });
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
  F("legumes", "Légumes cuits", "portion 200 g", 60, 3, 9, 0.5, "veg", 2),
  F("salade", "Salade verte + vinaigrette", "1 c. à soupe d'huile", 100, 1, 2, 10, "veg", 1),
  F("soupe", "Soupe de légumes", "bol 300 ml", 90, 3, 14, 2.5, "veg", 2),
  F("crudites", "Crudités (carottes râpées, tomates…)", "100 g", 35, 1, 6, 0.3, "veg", 1),
  F("legsurg", "Poêlée de légumes surgelés", "200 g", 110, 4, 14, 3.5, "veg", 2),
  F("ratatouille", "Ratatouille", "200 g", 130, 2.5, 12, 7, "veg", 2),
  F("haricotsv", "Haricots verts", "150 g", 45, 2.7, 6, 0.3, "veg", 1.5),
  F("quichel", "Quiche lorraine", "1 part (150 g)", 400, 13, 25, 28, "plat"),
  F("quichev", "Quiche légumes-fromage", "1 part (150 g)", 360, 12, 24, 24, "plat", 0.5),
  F("pizza", "Pizza margherita", "½ pizza", 400, 16, 50, 14, "plat"),
  F("huile", "Huile d'olive", "1 c. à soupe", 90, 0, 0, 10, "gras"),
  F("beurre", "Beurre", "10 g", 75, 0, 0, 8.2, "gras"),
  F("creme", "Crème fraîche", "2 c. à soupe (30 g)", 90, 0.7, 1, 9, "gras"),
  F("banane", "Banane", "1 moyenne", 105, 1.3, 27, 0.4, "snack", 1),
  F("pomme", "Pomme", "1 moyenne", 80, 0.4, 19, 0.3, "snack", 1),
  F("compote", "Compote sans sucre ajouté", "100 g", 55, 0.3, 12, 0.1, "snack", 1),
  F("clementines", "Clémentines", "2 fruits", 70, 1.2, 16, 0.3, "snack", 1),
  F("orange", "Orange", "1 moyenne", 70, 1.3, 15, 0.2, "snack", 1),
  F("fruitsrouges", "Fruits rouges (frais ou surgelés)", "100 g", 45, 1, 8, 0.4, "snack", 1),
  F("kiwi", "Kiwis", "2 fruits", 90, 1.7, 20, 0.8, "snack", 1),
  F("abricotsecs", "Abricots secs", "30 g (4 fruits)", 80, 1, 17, 0.2, "snack", 1),
  F("amandes", "Amandes", "20 g (une poignée)", 120, 4.2, 1.8, 10.5, "snack"),
  F("cacahuete", "Beurre de cacahuète", "1 c. à soupe (15 g)", 92, 3.8, 2.4, 7.5, "snack"),
  F("chocnoir", "Chocolat noir", "2 carrés (10 g)", 55, 0.8, 3.5, 4.2, "snack"),
  F("biscuits", "Petits-beurre", "2 biscuits", 70, 1.2, 12, 2, "snack"),
  F("barreprot", "Barre protéinée", "1 barre (45 g)", 180, 15, 15, 6, "snack"),
  F("chips", "Chips", "30 g", 160, 2, 15, 10, "snack"),
  F("jus", "Jus d'orange 100 % pur jus", "verre 15 cl", 65, 1, 14, 0.2, "boisson", 1),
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

// Activities you can log. met = [douce, modérée, soutenue]. renfo = counts as a strength day.
export const ACTS = [
  { id: "marche", name: "Marche", icon: "🚶‍♀️", met: [2.8, 3.5, 4.5], renfo: false, min: 30 },
  { id: "velo", name: "Vélo d'appartement", icon: "🚴‍♀️", met: [3.5, 5.5, 7], renfo: false, min: 30 },
  { id: "pedalier", name: "Pédalier sous le bureau", icon: "🦶", met: [2, 2.5, 3.5], renfo: false, min: 30 },
  { id: "natation", name: "Natation", icon: "🏊‍♀️", met: [5, 6, 8], renfo: false, min: 30 },
  { id: "danse", name: "Danse", icon: "💃", met: [3.5, 5, 6.5], renfo: false, min: 10 },
  { id: "halteres", name: "Renforcement / haltères", icon: "🏋️‍♀️", met: [2.8, 3.5, 5], renfo: true, min: 10 },
  { id: "pilates", name: "Pilates / yoga", icon: "🧘‍♀️", met: [2.5, 3, 4], renfo: true, min: 20 },
  { id: "menage", name: "Ménage actif", icon: "🧹", met: [2.8, 3.3, 4], renfo: false, min: 20 },
  { id: "autre", name: "Autre activité", icon: "✨", met: [3, 4, 6], renfo: false, min: 20 },
];
// Aquatonic Rennes classes (aquatonic.fr/rennes/fitness). group "aqua" = shown under the Aquatonic tile.
const AQ = (id, name, icon, sub, met, renfo, min, desc) => ({ id, name, icon, sub, met, renfo, min, desc, group: "aqua" });
ACTS.push(
  AQ("aquawork", "AquaWork", "🏋️‍♀️", "eau", [3.5, 4.5, 5.5], true, 30, "Renforcement musculaire dans l'eau avec tube de résistance et frite : abdos, dos, poitrine, fessiers."),
  AQ("aquadynamic", "AquaDynamic", "⚡", "eau", [4, 5.5, 6.5], true, 30, "Aquagym énergique en musique : sauts, courses et renforcement avec la résistance de l'eau."),
  AQ("aquatonus", "AquaTonus", "🌀", "eau", [4, 5, 6], true, 30, "Entre AquaDynamic et AquaWork : renforcement, séquences de cardio et temps de relaxation."),
  AQ("aquagym", "Aquagym", "🌊", "eau", [2.5, 3.5, 4.5], false, 30, "Aquagym douce, tête hors de l'eau, qui sollicite tous les muscles en douceur."),
  AQ("aquaboxing", "AquaBoxing", "🥊", "eau", [5, 6.5, 8], false, 30, "Boxe aquatique : mouvements d'arts martiaux sur un rythme intense. Surtout du cardio."),
  AQ("aquabike", "AquaBodyBike", "🚲", "eau", [5, 6.5, 8.5], false, 45, "Vélo dans l'eau en musique : cardio, cuisses, fessiers, abdos. 30 ou 45 min."),
  AQ("aquapilates", "AquaPilates", "🧘‍♀️", "eau", [2.5, 3, 3.5], true, 30, "Pilates dans l'eau : gainage, muscles profonds, équilibre, respiration."),
  AQ("aquatonic", "Autre cours aquatique", "💧", "eau", [4, 5, 6.5], true, 30, "Un autre cours dans l'eau : précise lequel."),
  AQ("bodypump", "BodyPump", "🏋️", "salle", [4, 5, 6], true, 45, "Renforcement avec barre et poids, en musique."),
  AQ("specialrenfo", "Spécial Renfo", "💪", "salle", [3.5, 4.5, 5.5], true, 45, "Renforcement, gainage et parfois un peu de cardio."),
  AQ("caf", "CAF", "🍑", "salle", [3.5, 4.5, 5.5], true, 30, "Cuisses, abdos, fessiers."),
  AQ("shapes", "Les Mills Shapes", "✨", "salle", [3.5, 4.5, 5.5], true, 30, "Inspiré du Pilates et du body sculpt."),
  AQ("crosstraining", "Cross training", "🔥", "salle", [5, 6.5, 8], true, 45, "Circuit qui fait travailler tous les muscles, avec du cardio."),
  AQ("bodyattack", "BodyAttack", "🏃‍♀️", "salle", [6, 7.5, 9], false, 45, "Cardio sportif : courses, sauts, force et endurance."),
  AQ("bodyjam", "Body Jam", "💃", "salle", [5, 6, 7.5], false, 45, "Cardio dansé, nouvelle chorégraphie à chaque séance."),
  AQ("rpm", "RPM", "🚴‍♀️", "salle", [6, 7.5, 9], false, 50, "Vélo en salle (indoor cycling) d'environ 50 min."),
  AQ("bodybalance", "BodyBalance", "☯️", "salle", [2.5, 3, 4], false, 45, "Inspiré du yoga, du tai-chi et du Pilates : posture et souplesse."),
  AQ("pilatesaq", "Pilates", "🧘", "salle", [2.5, 3, 4], true, 45, "Méthode Pilates : gainage, posture et souplesse."),
  AQ("hathayoga", "Hatha yoga", "🕉️", "salle", [2, 2.5, 3], false, 45, "Yoga traditionnel."),
  AQ("stretching", "Stretching", "🤸‍♀️", "salle", [2, 2.3, 2.8], false, 30, "Étirements et relaxation."),
);
export const INTENSITY = [["Douce", "tu peux chanter"], ["Modérée", "tu peux parler"], ["Soutenue", "tu es essoufflée"]];

// How to do each exercise: what the mini-sessions and the timer show.
export const EX = {
  repos: { name: "Repos", rest: true, how: "Souffle, bois une gorgée d'eau, secoue les bras et les jambes." },
  recup: { name: "Récupère", rest: true, how: "Ralentis et reprends ton souffle tranquillement." },
  squat: { name: "Squats lents", how: "Pieds écartés à largeur d'épaules, pointes un peu vers l'extérieur. Descends en 3 secondes comme pour t'asseoir sur une chaise, fesses en arrière. Remonte en poussant dans les talons.", tip: "Genoux dans l'axe des pieds, dos droit. Trop dur ? Descends moins bas." },
  pointes: { name: "Montées sur pointes", how: "Debout, mains posées sur un plan de travail. Monte sur la pointe des pieds en 1 seconde, tiens 1 seconde, redescends lentement.", tip: "Bon pour les mollets et la circulation des jambes." },
  curl: { name: "Curl biceps", how: "Debout, un haltère dans chaque main, paumes vers l'avant, coudes collés au corps. Plie les coudes pour monter les haltères vers les épaules, puis redescends en 3 secondes.", tip: "Seuls les avant-bras bougent : ne balance pas le dos." },
  devepaules: { name: "Développé épaules", how: "Haltères à hauteur des oreilles, paumes vers l'avant. Pousse vers le plafond sans bloquer les coudes, puis redescends lentement.", tip: "Serre le ventre pour ne pas creuser le bas du dos." },
  rowing: { name: "Rowing penché", how: "Genoux un peu pliés, buste penché vers l'avant, dos bien plat, bras tendus vers le sol. Tire les haltères vers les hanches en serrant les omoplates, puis redescends.", tip: "Regarde le sol un peu devant toi pour garder la nuque alignée." },
  triceps: { name: "Extension triceps", how: "Assise ou debout, un haltère tenu à deux mains derrière la tête, coudes pointés vers le plafond. Tends les bras vers le haut, puis redescends l'haltère derrière la tête.", tip: "Garde les coudes près des oreilles." },
  lateral: { name: "Élévations latérales", how: "Bras le long du corps, un haltère dans chaque main. Monte les bras sur les côtés jusqu'à hauteur des épaules, coudes légèrement pliés, puis redescends en 3 secondes.", tip: "Ne monte pas plus haut que les épaules. Trop dur ? Plie davantage les coudes." },
  danse: { name: "Danse libre", how: "Mets une chanson rythmée et bouge comme tu veux : pas sur place, bras en l'air, tours sur toi-même. Le but est d'être un peu essoufflée.", tip: "Personne ne regarde : plus c'est grand, plus ça compte." },
  chaise: { name: "Chaise contre le mur", how: "Dos collé au mur, glisse vers le bas jusqu'à plier les genoux (à angle droit si tu peux, sinon moins). Tiens la position en respirant calmement.", tip: "Genoux au-dessus des chevilles. Version brossage de dents : un demi-squat suffit." },
  pompesbureau: { name: "Pompes contre le bureau", how: "Mains sur le bord d'un bureau stable, à largeur d'épaules. Recule les pieds pour que ton corps forme une planche. Plie les coudes pour amener la poitrine vers le bureau, puis repousse.", tip: "Plus les pieds sont loin, plus c'est dur. Contre un mur, c'est plus facile." },
  assisdebout: { name: "Assis-debout", how: "Assise au bord de la chaise, pieds à plat. Lève-toi sans t'aider des mains, puis rassieds-toi lentement en 3 secondes.", tip: "Pour corser : bras croisés sur la poitrine." },
  etirement: { name: "Étirement bras au ciel", how: "Debout, doigts entrelacés, pousse les paumes vers le plafond. Grandis-toi en respirant profondément, puis penche-toi doucement d'un côté, puis de l'autre.", tip: "Aucune douleur : juste une sensation d'étirement." },
  pont: { name: "Pont fessier", how: "Allongée sur le dos, genoux pliés, pieds à plat. Pousse dans les talons pour monter le bassin jusqu'à aligner genoux, hanches et épaules. Serre les fesses 1 seconde, puis redescends.", tip: "Ce sont les fesses qui travaillent : ne creuse pas le bas du dos." },
  planche: { name: "Planche sur les genoux", how: "Avant-bras au sol, coudes sous les épaules, genoux posés. Aligne tête, dos et cuisses, rentre le ventre et tiens la position.", tip: "Les fesses ne montent pas et ne s'affaissent pas. Respire normalement." },
  deadbug: { name: "Dead bug", how: "Allongée sur le dos, bras tendus vers le plafond, genoux pliés au-dessus des hanches. Descends lentement le bras droit derrière la tête et la jambe gauche vers le sol, reviens, puis change de côté.", tip: "Le bas du dos reste collé au sol tout le temps." },
  superman: { name: "Superman", how: "Allongée sur le ventre, bras tendus devant toi. Décolle un peu les bras, la poitrine et les jambes du sol, tiens 2 secondes, puis redescends.", tip: "Regarde le sol, nuque longue. Un petit mouvement suffit." },
  fentes: { name: "Fentes alternées", how: "Debout, fais un grand pas en avant et descends le genou arrière vers le sol. Le genou avant reste au-dessus de la cheville. Remonte et change de jambe.", tip: "Tiens-toi à un dossier de chaise si l'équilibre est difficile." },
  abducg: { name: "Abductions, côté gauche", how: "Allongée sur le côté droit, tête posée sur le bras, jambes tendues. Monte la jambe gauche d'environ 40 cm, pointe de pied vers l'avant, puis redescends lentement.", tip: "Ne bascule pas le bassin vers l'arrière." },
  abducd: { name: "Abductions, côté droit", how: "Même mouvement allongée sur le côté gauche : monte la jambe droite d'environ 40 cm, puis redescends lentement.", tip: "Ne bascule pas le bassin vers l'arrière." },
  pompescanape: { name: "Pompes inclinées", how: "Mains sur l'assise du canapé (ou d'une chaise calée contre un mur), corps en planche. Descends la poitrine vers l'assise, puis repousse.", tip: "Genoux au sol si c'est trop dur." },
  escaliers: { name: "Escaliers", how: "Monte et descends les escaliers à ton rythme, en t'aidant de la rampe.", tip: "Tu dois être essoufflée tout en pouvant encore parler." },
  velovite: { name: "Pédale vite", how: "Augmente la cadence ou la résistance : tu dois être bien essoufflée, sans pouvoir tenir une conversation.", tip: "30 secondes seulement : donne tout." },
  velocalme: { name: "Pédale tranquille", rest: true, how: "Pédale doucement pour récupérer avant la prochaine accélération." },
  marche: { name: "Marche", how: "Marche d'un bon pas, dehors ou dans l'appartement, épaules relâchées et bras qui balancent.", tip: "Après un repas, ça aide aussi la digestion." },
};

const rep = (n, steps) => Array.from({ length: n }, () => steps).flat();
// steps: [exercise key, seconds]
export const SESSIONS = [
  { id: "cafe", name: "Squats café", when: "Pendant que l'eau chauffe", type: "muscle", target: "Cuisses et fessiers", met: 5, steps: [["squat", 40], ["repos", 20], ["squat", 40], ["repos", 20], ["pointes", 40]] },
  { id: "bras", name: "Bras 2 kg", when: "Haltères posés à côté du bureau", type: "muscle", target: "Bras, épaules et haut du dos", met: 3.5, steps: [["curl", 45], ["repos", 15], ["devepaules", 45], ["repos", 15], ["rowing", 45], ["repos", 15], ["triceps", 45], ["repos", 15], ["lateral", 45]] },
  { id: "chanson", name: "Une chanson, une danse", when: "Entre deux réunions", type: "cardio", target: "Cœur et bonne humeur", met: 5, steps: [["danse", 210]] },
  { id: "dents", name: "Chaise du brossage", when: "Pendant le brossage de dents", type: "muscle", target: "Cuisses et mollets", met: 3, steps: [["chaise", 40], ["pointes", 40], ["chaise", 40]] },
  { id: "bureau", name: "Fin de réunion", when: "Dès que tu raccroches", type: "muscle", target: "Pectoraux, bras et cuisses", met: 4, steps: [["pompesbureau", 40], ["repos", 15], ["assisdebout", 40], ["repos", 15], ["etirement", 30]] },
  { id: "canape", name: "Gainage canapé", when: "Pendant un épisode", type: "muscle", target: "Ventre, dos et fessiers", met: 3.5, steps: [["pont", 40], ["repos", 20], ["planche", 30], ["repos", 20], ["deadbug", 40], ["repos", 20], ["superman", 30]] },
  { id: "tv", name: "Jambes devant la TV", when: "Pendant la pub ou le générique", type: "muscle", target: "Cuisses, fessiers et bras", met: 4, steps: [["fentes", 40], ["repos", 20], ["abducg", 40], ["abducd", 40], ["repos", 20], ["pompescanape", 30]] },
  { id: "escaliers", name: "Snack escaliers", when: "Si tu as des escaliers à portée", type: "cardio", target: "Cœur et cuisses", met: 8, steps: [["escaliers", 60], ["recup", 30], ["escaliers", 60]] },
  { id: "velohiit", name: "Vélo fractionné doux", when: "Avec une série devant toi", type: "cardio", target: "Cœur, endurance", met: 6.5, steps: rep(5, [["velovite", 30], ["velocalme", 90]]) },
  { id: "digest", name: "Marche digestive", when: "Juste après le déjeuner", type: "cardio", target: "Digestion et glycémie", met: 3.5, steps: [["marche", 600]] },
];
export const sessSec = s => s.steps.reduce((a, x) => a + x[1], 0);
export const isRest = k => !!EX[k]?.rest;

export const DEFAULTS = {
  weight: 60, bmr: 1300, factor: 1.35, deficit: 100, protPerKg: 1.6, fatPct: 30, actShare: 80, waterGoal: 8, waterShow: true, waterMl: 250, moveGoal: 30, fvShow: true, fvGoal: 5,
  apiKey: "", prefs: "", inbody: null, theme: "light",
};
