// Claude calls, made from the phone with the user's own OpenRouter API key.
// The key never leaves this device except to openrouter.ai, which forwards to Claude.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// OpenRouter speaks the Anthropic Messages API at this address (the SDK appends /v1/messages).
const BASE_URL = "https://openrouter.ai/api";
const MODEL = "anthropic/claude-haiku-5.5"; // ~20x cheaper than Sonnet, fine for meal estimates

export class AiError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// OpenRouter's CORS only lets a browser send a fixed list of headers: drop the SDK's
// anthropic-* and helper headers so the phone's preflight request passes.
const ALLOWED = /^(authorization|content-type|accept|x-title|http-referer|x-stainless-(lang|package-version|os|arch|runtime|runtime-version|retry-count|timeout))$/i;
function corsFetch(url, init = {}) {
  const headers = new Headers();
  new Headers(init.headers).forEach((v, k) => { if (ALLOWED.test(k)) headers.set(k, v); });
  headers.set("X-Title", "Nabooru");
  return fetch(url, { ...init, headers });
}

let client = null, clientKey = null;
function getClient(apiKey) {
  if (!apiKey) throw new AiError("no_key");
  if (/^sk-ant-/.test(apiKey)) throw new AiError("old_key");
  if (!client || clientKey !== apiKey) {
    // Personal app: the key is typed by its owner and stored on her phone only.
    // OpenRouter wants the key as "Authorization: Bearer", hence authToken and no apiKey.
    client = new Anthropic({ apiKey: null, authToken: apiKey, baseURL: BASE_URL, fetch: corsFetch, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 });
    clientKey = apiKey;
  }
  return client;
}

async function ask(apiKey, content, schema, { effort = "low", signal, tools } = {}) {
  const c = getClient(apiKey);
  try {
    const messages = [{ role: "user", content }];
    let res;
    // server tools (web fetch) may pause a long turn: send it back so the server carries on
    for (let i = 0; i < 4; i++) {
      res = await c.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort, format: zodOutputFormat(schema) },
        // only route to OpenRouter providers that support every field sent (structured output, effort)
        provider: { require_parameters: true },
        ...(tools ? { tools } : {}),
        messages,
      }, { signal });
      if (res.stop_reason !== "pause_turn") break;
      if (messages.length > 1) messages[1].content = [...messages[1].content, ...res.content];
      else messages.push({ role: "assistant", content: res.content });
    }
    if (res.stop_reason === "refusal") throw new AiError("refusal");
    if (res.stop_reason === "max_tokens" || !res.parsed_output) throw new AiError("parse");
    return res.parsed_output;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.APIUserAbortError) throw new AiError("cancelled");
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("auth");
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError("auth");
    if (e instanceof Anthropic.RateLimitError) throw new AiError("rate");
    if (e instanceof Anthropic.BadRequestError) throw new AiError("bad_request", e.message);
    if (e instanceof Anthropic.APIError && e.status === 402) throw new AiError("credit");
    if (e instanceof Anthropic.APIConnectionError) throw new AiError("offline");
    if (e instanceof Anthropic.APIError) throw new AiError("api", e.message);
    throw new AiError("parse", e && e.message);
  }
}

export function aiMessage(e) {
  switch (e && e.code) {
    case "no_key": return "Ajoute ta clé API OpenRouter dans Profil → Réglages pour utiliser cette fonction.";
    case "old_key": return "Cette clé vient d'Anthropic (sk-ant-…). L'app passe maintenant par OpenRouter : colle une clé OpenRouter (sk-or-…) dans Profil → Réglages.";
    case "auth": return "Clé API refusée. Vérifie ta clé OpenRouter dans Profil → Réglages.";
    case "credit": return "Crédit OpenRouter épuisé. Recharge ton compte sur openrouter.ai.";
    case "rate": return "Trop de demandes. Réessaie dans quelques minutes.";
    case "offline": return "Pas de connexion internet. Réessaie quand tu es en ligne.";
    case "refusal": return "Claude n'a pas pu répondre à cette demande. Reformule-la.";
    case "cancelled": return "";
    case "fetch": return "Claude n'a pas pu lire une recette à cette adresse. Vérifie le lien, ou copie la liste d'ingrédients dans « Créer la recette avec Claude ».";
    case "parse": return "Réponse incomplète. Réessaie.";
    default: return "Claude n'a pas répondu. Réessaie dans un instant.";
  }
}

/* ---------- images: downscale on the phone before sending ---------- */
async function toImageBlock(file) {
  const bmp = await createImageBitmap(file);
  const max = 1568, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  const data = cv.toDataURL("image/jpeg", 0.85).split(",")[1];
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data } };
}
async function withImages(files, text) {
  const imgs = [];
  for (const f of (files || []).slice(0, 4)) imgs.push(await toImageBlock(f));
  return [...imgs, { type: "text", text }];
}

/* ---------- schemas ---------- */
const Item = z.object({ name: z.string(), portion: z.string(), kcal: z.number(), p: z.number(), g: z.number(), l: z.number(), fv: z.number() });
const LabelSchema = z.object({
  name: z.string(), kcal: z.number(), p: z.number(), g: z.number(), l: z.number(),
  portion_g: z.number(), source: z.enum(["etiquette", "estimation"]), note: z.string(),
});
const DishSchema = z.object({ kcal: z.number(), p: z.number(), g: z.number(), l: z.number(), comment: z.string() });
const Ing = z.object({ name: z.string(), grams: z.number(), kcal100: z.number(), p100: z.number(), g100: z.number(), l100: z.number(), fv100: z.number() });
const MealSchema = z.object({ dishes: z.array(z.object({ name: z.string(), ingredients: z.array(Ing) })), items: z.array(Item), comment: z.string() });
const NewDishSchema = z.object({ name: z.string(), portion: z.string(), servings: z.number(), ingredients: z.array(Ing), comment: z.string() });
const ActSchema = z.object({ kcal: z.number(), comment: z.string() });
const IdeasSchema = z.object({ ideas: z.array(z.object({ titre: z.string(), description: z.string(), kcal: z.number(), p: z.number() })) });

const FV_RULE = `fv : nombre de portions de fruits et légumes au sens du PNNS, au demi près (1 portion = 80 à 100 g de fruits ou légumes frais, surgelés, en conserve, en soupe ou en compote sans sucre ajouté ; un verre de jus compte 1 au maximum ; les graines (courge, chia, lin, tournesol, sésame…) comptent : 30 g = 1 portion ; les fruits à coque (amandes, noix, noisettes, pistaches, cajou…) comptent : 20 g = 1 portion ; les petites graines germées (alfalfa, radis, brocoli, poireau…) comptent : 20 g = 1 portion ; les pousses de soja comptent comme un légume (100 g = 1 portion) ; les pommes de terre et les légumes secs comme les lentilles ne comptent pas ; 0 si aucun)`;
const profileLine = prefs => `Profil de l'utilisatrice : ${prefs || "femme adulte, objectif recomposition corporelle (moins de gras, plus de muscle), priorité aux protéines."} Elle mange végétarien (œufs, laitiers et soja bienvenus ; mais jamais d'œufs durs, pochés, mollets ou à la coque : brouillés, en omelette, au plat ou dans une préparation, oui) ; comme poisson seulement thon, truite (pas de saumon), maquereau (à la moutarde) ; pas de viande. Les idées et astuces proposées doivent respecter ça.`;

/* ---------- features ---------- */
export async function estimateMeal(apiKey, { text, files, prefs, signal }) {
  const prompt = `Tu es diététicien. Estime les apports de ce que j'ai mangé. Si la quantité n'est pas précisée, prends une portion française typique pour une femme adulte.
${files && files.length ? "Une photo du repas est jointe : sers-toi de la photo ET de la description ensemble." : ""}
Description : """${text || "voir la photo"}"""
Range chaque chose mangée dans l'une des deux listes :
- dishes : les plats cuisinés ou composés de plusieurs ingrédients (assiette de pâtes au pesto, salade composée, quiche, curry, sandwich…). Pour chacun : name (nom court du plat en français, avec une majuscule) et ${ING_RULE.replace("la liste des ingrédients de la recette ENTIÈRE", "la liste de ses ingrédients POUR LA PORTION QUE J'AI MANGÉE").replace("dans la recette entière", "dans ma portion")}.
- items : les aliments simples, pris tels quels (une pomme, un yaourt, un carré de chocolat, un verre de vin, une tranche de pain…). Pour chacun : name (nom court en français), portion (quantité estimée), kcal, p (protéines g), g (glucides g), l (lipides g), valeurs pour la portion indiquée, arrondies. ${FV_RULE}.
comment : une phrase courte et bienveillante en français, avec une astuce protéines si utile. Sans aucun chiffre (ni grammes, ni kcal, ni pourcentage) : l'app calcule elle-même les valeurs à partir des ingrédients.
${profileLine(prefs)}`;
  return ask(apiKey, await withImages(files, prompt), MealSchema, { signal });
}

export async function readLabel(apiKey, { files, signal }) {
  const prompt = `Ces photos montrent l'emballage d'un produit alimentaire vendu en France (tableau nutritionnel, devant du paquet ou code-barre).
Lis le tableau nutritionnel pour 100 g (ou 100 ml) : kcal, p (protéines g), g (glucides g), l (lipides g).
Si le tableau n'est pas lisible, identifie le produit (marque, nom) et donne des valeurs typiques avec source "estimation" ; sinon source "etiquette".
name : nom court du produit avec la marque. portion_g : portion habituelle en grammes (celle du paquet si indiquée). note : une phrase courte en français, par exemple sur la teneur en protéines.`;
  return ask(apiKey, await withImages(files, prompt), LabelSchema, { signal });
}

export async function estimateDish(apiKey, { name, recipe, servings, signal }) {
  const prompt = `Tu es diététicien. Voici une recette maison${name ? " (" + name + ")" : ""} pour ${servings} portions :
"""${recipe}"""
Calcule les valeurs nutritionnelles pour UNE portion : kcal, p (protéines g), g (glucides g), l (lipides g).
comment : une phrase en français sur la teneur en protéines et une astuce simple pour l'augmenter.`;
  return ask(apiKey, prompt, DishSchema, { signal });
}

export async function createDish(apiKey, { text, files, current, servings, prefs, signal }) {
  const prompt = `Tu es diététicien. ${current ? "Voici un plat maison : " + JSON.stringify(current) + ". Mets à jour sa liste d'ingrédients selon cette demande" : "Crée la recette d'un plat maison à partir de cette description"}${files && files.length ? " (une photo est jointe : recette, page de livre ou assiette)" : ""} :
"""${text || "voir la photo"}"""
Si des quantités manquent, prends une recette française typique.${servings ? " La recette fait " + servings + " portions." : ""} Rends :
name : nom court du plat en français ; servings : nombre de portions de la recette ; portion : description d'une portion (ex. "1 part (1/6 de quiche)") ;
${ING_RULE} ;
comment : une phrase courte en français sur les protéines, avec une astuce simple pour en ajouter si utile. Sans aucun chiffre (ni grammes, ni kcal, ni pourcentage) : l'app calcule elle-même les valeurs à partir des ingrédients.
${profileLine(prefs)}`;
  return ask(apiKey, await withImages(files, prompt), NewDishSchema, { signal });
}

export async function importRecipe(apiKey, { url, page, types, prefs, signal }) {
  const schema = NewDishSchema.extend({ ok: z.boolean(), image: z.string(), types: z.array(z.enum(types)) });
  // the app reads the page itself when it can (more reliable than a fetch tool through OpenRouter)
  const src = page
    ? `Tu es diététicien. Voici le texte de la page de recette ${url} (entre les balises) :\n<page>\n${page}\n</page>`
    : `Tu es diététicien. Lis la recette publiée à cette adresse avec ton outil de lecture de page web : ${url}`;
  const prompt = `${src}
Rends :
ok : false si la page ne peut pas être lue ou ne contient pas de recette (alors laisse le reste vide) ;
name : le nom de la recette en français, court ; servings : le nombre de portions indiqué par la recette ; portion : description d'une portion (ex. "1 part (1/4 du plat)") ;
${ING_RULE}. Reprends exactement les ingrédients et quantités de la recette (convertis cuillères, tasses (cups), onces, pièces et sachets en grammes ou ml ; si la page est dans une autre langue, traduis tout en français) ; ignore le sel, le poivre et les ingrédients "facultatifs" sans quantité ;
image : l'adresse https complète de la photo principale de la recette (balise og:image), ou "" ;
types : 1 ou 2 types parmi ${types.join(", ")} (repas = plat principal) ;
comment : une phrase courte en français sur les protéines du plat, avec une astuce simple pour en ajouter si utile. Sans aucun chiffre (ni grammes, ni kcal, ni pourcentage) : l'app calcule elle-même les valeurs à partir des ingrédients.
Ne recopie pas les étapes de préparation.
${profileLine(prefs)}`;
  // OpenRouter's own fetch tool (Anthropic's web_fetch does not go through OpenRouter)
  const r = await ask(apiKey, prompt, schema, page ? { signal } : { signal, tools: [{ type: "openrouter:web_fetch", parameters: { max_uses: 3 } }] });
  if (!r.ok || !r.ingredients.length) throw new AiError("fetch");
  return r;
}

export async function suggestMeals(apiKey, { prefs, eaten, kcalLeft, protLeft, mealLabel, dishes, signal }) {
  const prompt = `${profileLine(prefs)}
Aujourd'hui j'ai déjà mangé : ${eaten || "rien"}.
Il me reste environ ${kcalLeft} kcal et ${protLeft} g de protéines pour la journée. Prochain repas : ${mealLabel}.
${dishes ? "Mes plats maison habituels : " + dishes + "." : ""}
Propose 3 idées simples et réalistes pour ce repas (préparation courte, ingrédients de supermarché français), qui aident à combler les protéines sans dépasser les calories.
Pour chaque idée : titre, description (une ou deux phrases), kcal, p (protéines g).`;
  const r = await ask(apiKey, prompt, IdeasSchema, { effort: "medium", signal });
  return r.ideas.slice(0, 3);
}

export async function estimateActivity(apiKey, { activity, detail, minutes, intensity, weight, signal }) {
  const prompt = `Tu es coach sportif. Estime les calories dépensées (en plus du métabolisme de repos, comme les montres de sport) par une femme de ${weight} kg pour cette activité :
activité : ${activity}${detail ? " (" + detail + ")" : ""} ; durée : ${minutes} min ; intensité ressentie : ${intensity}.
Rends kcal (nombre entier réaliste, ni optimiste ni pessimiste) et comment : une phrase courte en français qui explique l'estimation (par exemple la fourchette habituelle).`;
  return ask(apiKey, prompt, ActSchema, { signal });
}

export async function estimateFood(apiKey, { text, files, cats, signal }) {
  const schema = z.object({ name: z.string(), portion: z.string(), cat: z.enum(cats.map(c => c[0])), kcal: z.number(), p: z.number(), g: z.number(), l: z.number(), fv: z.number() });
  const prompt = `Tu es diététicien. Donne les valeurs nutritionnelles de cet aliment, pour la portion indiquée (sinon une portion française habituelle) :
"""${text || "(voir la photo)"}"""${files && files.length ? "\nUne photo de l'aliment est jointe : reconnais-le et estime sa portion avec la photo ET la description." : ""}
Utilise les valeurs des tables françaises (Ciqual) ou de l'étiquette du produit s'il s'agit d'une marque connue.
Rends : name (nom court en français, avec la marque si citée), portion (ex. "1 pot (140 g)"), cat (catégorie parmi : ${cats.map(c => c[0] + " = " + c[1]).join(", ")}), kcal, p (protéines g), g (glucides g), l (lipides g), arrondis.
${FV_RULE}.`;
  return ask(apiKey, await withImages(files, prompt), schema, { signal });
}

const Change = z.object({ type: z.enum(["ajout", "remplacement"]), avant: z.string(), apres: z.string(), pourquoi: z.string(), gainP: z.number() });
// a meal tweak: an addition, or a variant of ONE of the meal's foods (by its number); the app keeps every other food as it was
const MealTweak = z.object({ type: z.enum(["ajout", "variante"]), index: z.number(), avant: z.string(), apres: z.string(), pourquoi: z.string(), gainP: z.number(), item: Item });
const ImproveMealSchema = z.object({ titre: z.string(), changes: z.array(MealTweak), comment: z.string() });
const ImproveDishSchema = z.object({ name: z.string(), portion: z.string(), servings: z.number(), ingredients: z.array(Ing), changes: z.array(Change), comment: z.string() });
const ING_RULE = `ingredients : la liste des ingrédients de la recette ENTIÈRE ; pour chacun : name (nom court en français), grams (quantité en grammes ou ml dans la recette entière, ex. 3 œufs = 150), kcal100, p100, g100, l100 (valeurs pour 100 g, tables Ciqual ou étiquette d'une marque connue), fv100 (portions de fruits et légumes pour 100 g au sens du PNNS : environ 1,1 pour un fruit ou un légume, 3,3 pour des graines (courge, chia, lin, tournesol, sésame…), 5 pour des fruits à coque entiers (amandes, noix, noisettes, pistaches, cajou) et pour des petites graines germées (alfalfa, radis, brocoli…), mais 1,1 pour des pousses de soja, 0 pour le reste, et 0 pour les pommes de terre et les légumes secs)`;
const IMPROVE_RULES = `Améliore-le SANS LE TRANSFORMER : ce doit rester exactement le même repas, avec les mêmes aliments et le même plaisir. On doit le reconnaître au premier coup d'œil.
- Garde TOUS les aliments d'origine. Ne supprime rien, ne remplace jamais un aliment par un aliment différent.
- 1 à 3 petits changements, de deux sortes seulement, LES VARIANTES D'ABORD :
  • variante (à privilégier) : le MÊME aliment dans une version plus complète ou plus riche en protéines, qui garde son nom, sa forme et son goût, et qu'on trouve en supermarché français (brioche → brioche complète ou brioche aux céréales ; pain blanc → pain complet ou pain protéiné ; céréales → même type de céréales version complète ou protéinée ; chocolat chaud à l'eau → chocolat chaud au lait + 1 cuillère de whey chocolat ; pâtes → pâtes complètes ou aux lentilles ; sauce à la crème → même sauce avec moitié skyr ; lait → lait enrichi en protéines ; yaourt → skyr ou yaourt grec de même parfum ; confiture → confiture allégée en sucre). Passe en revue CHAQUE aliment du repas et propose une variante pour chacun de ceux qui en ont une crédible, en commençant par ceux qui comptent le plus dans le repas ;
  • ajout : un petit complément qui va bien avec (graines de courge ou de chanvre saupoudrées, quelques amandes, des fruits rouges, une poignée de légumes…). Seulement s'il reste de la place après les variantes, ou si aucun aliment n'a de variante crédible ; au plus un ajout.
- INTERDIT de changer la nature d'un aliment ou du repas. Exemples interdits : chocolat chaud → café au lait ; brioche au Nutella → tartine de confiture ; pâtes carbonara → salade composée ; pizza → galette de légumes.
- Priorité aux protéines "invisibles", puis fibres et fruits/légumes. Produits de supermarché français.
- Respecte les goûts et contraintes indiqués. Les calories peuvent rester proches ou baisser un peu, mais n'explosent pas.`;

export async function improveMeal(apiKey, { items, prefs, signal }) {
  const prompt = `Tu es diététicien. Voici un repas que j'ai noté, aliment par aliment (numérotés) :
${items.map((x, i) => `${i + 1}. ${x.name} (${x.portion || "1 portion"}) : ${x.kcal} kcal, P ${x.p} g, G ${x.g} g, L ${x.l} g`).join("\n")}
${IMPROVE_RULES}
Rends :
titre : le nom du repas, à peine modifié (ex. "Chocolat chaud et brioche au Nutella +protéines") ;
changes : 1 à 3 changements, les variantes en premier ; pour chacun : type ("ajout" ou "variante"), index (pour une variante, le numéro de l'aliment d'origine qu'elle remplace ; 0 pour un ajout ; au plus une variante par aliment), avant (le nom de l'aliment d'origine, ou "" pour un ajout), apres (l'aliment ajouté ou la variante, avec sa quantité), pourquoi (une phrase courte), gainP (protéines gagnées en g, arrondi), item (l'aliment ajouté ou la variante complète, avec name, portion, kcal, p, g, l, fv : portions de fruits et légumes au sens du PNNS, 0 si aucun ; pour une variante, garde le nom d'origine en le complétant, ex. "Chocolat chaud au lait + whey").
Les aliments que tu ne cites pas restent tels quels.
comment : une phrase encourageante en français.
${profileLine(prefs)}`;
  const r = await ask(apiKey, prompt, ImproveMealSchema, { effort: "medium", signal });
  return buildImprovedMeal(items, r);
}

// Meaningful words of a food name, without accents or plurals ("Brioches au Nutella" → brioc, nutel)
const words = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").split(/[^a-z]+/)
  .filter(w => w.length >= 4 && !/^(avec|sans|pour|dans|plus|moins|demi|version|maison|nature)$/.test(w)).map(w => w.slice(0, 5));
export const sameFood = (a, b) => { const wb = new Set(words(b)); return words(a).some(w => wb.has(w)); };
// Checks Claude's tweaks against the original meal: every original food stays; a variant must still be the same food, otherwise it is dropped.
// Each change keeps the food it replaces (i, -1 for an addition) and its item, so that they can be chosen one by one.
export function buildImprovedMeal(orig, r) {
  const used = new Set(), changes = [];
  const sorted = [...r.changes].sort((a, b) => (a.type === "variante" ? 0 : 1) - (b.type === "variante" ? 0 : 1));
  let adds = 0;
  for (const c of sorted) {
    if (changes.length >= 3) break;
    const i = Math.round(c.index) - 1;
    if (c.type === "variante") {
      if (!(i >= 0 && i < orig.length) || used.has(i) || !sameFood(orig[i].name, c.item.name)) continue;
      used.add(i);
      changes.push({ type: "remplacement", i, item: { ...c.item }, avant: c.avant || orig[i].name, apres: c.apres, pourquoi: c.pourquoi, gainP: c.gainP });
    } else {
      if (adds++ >= 1) continue;
      changes.push({ type: "ajout", i: -1, item: { ...c.item }, avant: "", apres: c.apres, pourquoi: c.pourquoi, gainP: c.gainP });
    }
  }
  if (!changes.length) throw new AiError("parse");
  return { titre: r.titre, changes, orig, items: mealWith(orig, changes), comment: r.comment };
}
// the meal with only the chosen changes (all of them when no choice is given)
export function mealWith(orig, changes, sel) {
  const items = orig.map(x => ({ ...x }));
  changes.forEach((c, k) => { if (sel && !sel.has(k)) return; if (c.i >= 0) items[c.i] = { ...c.item }; else items.push({ ...c.item }); });
  return items;
}

export async function improveDish(apiKey, { dish, prefs, signal }) {
  const prompt = `Tu es diététicien. Voici un de mes plats maison : ${JSON.stringify(dish)}
${IMPROVE_RULES}
Pour une recette : garde tous les ingrédients d'origine avec leurs quantités ; un "remplacement" n'est permis que pour une variante du même ingrédient (crème → moitié crème moitié skyr, pâtes → pâtes complètes), jamais pour un autre ingrédient.
Pour chaque changement : type ("ajout" ou "remplacement"), avant (l'ingrédient d'origine, ou "" pour un ajout), apres (le nouvel ingrédient avec sa quantité), pourquoi (une phrase courte), gainP (protéines gagnées par part en g, arrondi).
Rends le plat amélioré : name (même nom avec une petite mention, ex. "Quiche poireaux-saumon +protéines"), portion, servings (le même nombre de portions), ${ING_RULE} (la liste COMPLÈTE, ingrédients inchangés compris), changes, et comment : une phrase en français.
${profileLine(prefs)}`;
  return ask(apiKey, prompt, ImproveDishSchema, { effort: "medium", signal });
}

export async function estimateIngredient(apiKey, { text, files, signal }) {
  const prompt = `Tu es diététicien. Donne cet ingrédient de recette : """${text || "(voir la photo)"}"""${files && files.length ? "\nUne photo de l'ingrédient est jointe : reconnais-le et estime la quantité avec la photo ET la description." : ""}
Rends name (nom court en français), grams (la quantité indiquée en grammes ou ml ; 100 si rien n'est précisé), kcal100, p100, g100, l100 (valeurs pour 100 g, tables Ciqual ou étiquette d'une marque connue), fv100 (portions de fruits et légumes pour 100 g au sens du PNNS : environ 1,1 pour un fruit ou un légume, 3,3 pour des graines, 5 pour des fruits à coque entiers (amandes, noix, noisettes…) et pour des petites graines germées (alfalfa, radis, brocoli…), mais 1,1 pour des pousses de soja, sinon 0).`;
  return ask(apiKey, await withImages(files, prompt), Ing, { signal });
}

export async function cookFromPantry(apiKey, { items, prefs, protLeft, signal }) {
  const prompt = `${profileLine(prefs)}
Voici ce que j'ai chez moi : ${items}.
Propose 3 repas simples à faire surtout avec ces produits (j'ai aussi sel, poivre, huile ; au plus 1 ou 2 produits à acheter, à signaler dans la description). Ils doivent être riches en protéines${protLeft > 0 ? ` (il me reste environ ${protLeft} g de protéines à manger aujourd'hui)` : ""}, rapides à préparer.
Pour chaque idée : titre, description (une ou deux phrases : quoi faire, et ce qu'il faudrait acheter s'il manque quelque chose), kcal et p (protéines g) pour une portion.`;
  const r = await ask(apiKey, prompt, IdeasSchema, { effort: "medium", signal });
  return r.ideas.slice(0, 3);
}

export async function fillPantry(apiKey, { text, files, tags, signal }) {
  const schema = z.object({ items: z.array(z.object({ name: z.string(), tag: z.enum(tags.map(t => t[0])) })), comment: z.string() });
  const prompt = `Aide-moi à faire l'inventaire de mon garde-manger.
${files && files.length ? "Des photos de mon frigo ou de mes placards sont jointes : liste les produits que tu reconnais avec assez de certitude." : ""}
Ce que j'ai écrit : """${text || "voir les photos"}"""
Pour chaque produit : name (nom court et générique en français, avec une majuscule, sans quantité ni marque, ex. « Pois chiches en conserve », « Skyr nature », « Cumin »), tag (rangement) parmi : ${tags.map(t => `${t[0]} = ${t[2]}`).join(" ; ")}.
Un produit par élément, sans doublon. comment : une phrase courte en français (ce que tu n'as pas pu identifier, s'il y a lieu ; sinon une remarque utile).`;
  return ask(apiKey, await withImages(files, prompt), schema, { signal });
}

export async function testKey(apiKey) {
  await ask(apiKey, "Réponds avec ok = true.", z.object({ ok: z.boolean() }));
  return true;
}
