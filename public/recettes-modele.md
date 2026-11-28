# Mes recettes Recompo

Fichier de recettes à importer dans Recompo (Plats → Mes plats → 📥 Importer).
Tout ce qui est avant la première recette (comme ce texte et la consigne) est ignoré par l'app.

## Consigne pour Claude (ou une autre IA)

Ajoute des recettes à ce fichier en respectant EXACTEMENT le format des exemples ci-dessous. Je te donnerai des liens ou des textes de recettes trouvées sur internet.

- Une recette = un titre de niveau 2 (`## Nom de la recette`), puis les lignes d'infos, puis les astuces, puis le tableau des ingrédients.
- Lignes d'infos (une par ligne, sous la forme `Clé : valeur`) :
  - `Portions :` nombre de parts de la recette entière (obligatoire).
  - `Une part :` description d'une part, ex. « 1 bol », « 1 part (1/6 de la quiche) » (facultatif).
  - `Type :` un ou deux parmi : petit-déj, plat, entrée, dessert, goûter, autre (« plat » = plat principal).
  - `Lien :` adresse de la recette d'origine (facultatif).
  - `Photo :` adresse https de la photo principale de la recette, en .jpg/.png/.webp (facultatif).
- `Astuces :` puis 1 à 3 lignes commençant par un tiret, pour rendre le plat plus protéiné sans le dénaturer (protéines « invisibles » : graines de courge ou de chanvre, skyr ou fromage blanc dans une sauce, parmesan, tofu, pâtes aux lentilles, pain complet ou aux céréales, lait à la place de l'eau ou de la crème…), puis fibres et fruits et légumes. Le plat doit rester végétarien, ou avec seulement thon, saumon ou maquereau. Forme d'une ligne :
  - `- Ajout : quantité + ingrédient (+X g prot.) — pourquoi, en une phrase courte`
  - `- Remplacement : ingrédient remplacé → nouvel ingrédient avec quantité (+X g prot.) — pourquoi`
  - X = protéines gagnées PAR PART, arrondies.
- Tableau des ingrédients, pour la recette ENTIÈRE, avec ces colonnes dans cet ordre :
  `Ingrédient | Quantité | kcal | Prot. | Gluc. | Lip. | Fruits/lég.`
  - Quantité : en g ou ml (« 250 g », « 20 cl », « 1 l »). Pour des pièces, mets le poids total entre parenthèses : « 3 œufs (165 g) », « 1 oignon (100 g) ». Convertis cuillères et sachets en g ou ml.
  - kcal, Prot., Gluc., Lip. : valeurs POUR 100 g (ou 100 ml) de l'ingrédient tel que pesé (cru ou sec si la recette le pèse ainsi), d'après la table Ciqual ou l'étiquette.
  - Fruits/lég. : portions de fruits et légumes pour 100 g : 1,1 pour un fruit ou un légume, 3,3 pour des graines (courge, chia, lin, tournesol, sésame), 0 pour le reste. Les pommes de terre et les légumes secs (lentilles, pois chiches) = 0.
  - Les décimales s'écrivent avec une virgule ou un point.
  - Ignore le sel, le poivre, l'eau et les ingrédients facultatifs sans quantité.
  - Si tu ne connais pas les valeurs d'un ingrédient courant, laisse ses 5 colonnes de valeurs vides : l'app le cherchera dans sa base.
  - Le tableau donne la recette d'origine : les astuces ne sont PAS ajoutées dedans.
- Pas d'étapes de préparation (l'app ne les garde pas), sauf si je te le demande : dans ce cas, mets-les APRÈS le tableau, sous une ligne `Étapes :`.
- Ne change pas le nom des colonnes ni des clés. Rends le fichier complet, recettes existantes comprises.

---

## Dahl de lentilles corail
Portions : 4
Une part : 1 bol
Type : plat
Lien : https://exemple.fr/dahl-lentilles-corail

Astuces :
- Ajout : 100 g de skyr nature dans la sauce, hors du feu (+3 g prot.) — plus crémeux, sans le goût
- Ajout : 40 g de graines de courge au service (+3 g prot.) — du croquant, et ça compte en légumes
- Remplacement : lait de coco → 100 ml de lait de coco + 100 ml de lait demi-écrémé (+1 g prot.) — moins gras, aussi onctueux

| Ingrédient | Quantité | kcal | Prot. | Gluc. | Lip. | Fruits/lég. |
|---|---|---|---|---|---|---|
| Lentilles corail (sèches) | 250 g | 340 | 24 | 50 | 1,5 | 0 |
| Lait de coco | 200 ml | 180 | 1,8 | 3 | 18 | 0 |
| Tomates concassées | 400 g | 25 | 1,2 | 4 | 0,2 | 1,1 |
| Oignon | 1 oignon (100 g) | 36 | 1,2 | 6,5 | 0,2 | 1,1 |
| Épinards frais | 100 g | 25 | 2,8 | 1,5 | 0,4 | 1,1 |
| Pâte de curry | 20 g | 150 | 2,5 | 12 | 9 | 0 |

## Overnight oats au skyr
Portions : 1
Une part : 1 pot
Type : petit-déj, goûter

Astuces :
- Ajout : 10 g de whey vanille (+8 g prot.) — le goût ne change presque pas

| Ingrédient | Quantité | kcal | Prot. | Gluc. | Lip. | Fruits/lég. |
|---|---|---|---|---|---|---|
| Flocons d'avoine | 40 g | 375 | 13 | 60 | 7 | 0 |
| Skyr nature | 150 g | 60 | 10 | 3,7 | 0,2 | 0 |
| Lait demi-écrémé | 100 ml |  |  |  |  |  |
| Graines de chia | 10 g | 490 | 17 | 8 | 31 | 3,3 |
| Myrtilles | 80 g | 57 | 0,7 | 12 | 0,3 | 1,1 |
