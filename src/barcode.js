// Live barcode scanning (Chrome Android's built-in BarcodeDetector)
// and product lookup in the Open Food Facts database.

export const canScanLive = () => "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

export async function startScanner(video, onCode) {
  // eslint-disable-next-line no-undef
  const detector = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  await video.play();
  let stopped = false, last = "", hits = 0;
  const loop = async () => {
    if (stopped) return;
    try {
      const codes = await detector.detect(video);
      const v = codes[0]?.rawValue;
      // require two identical reads in a row to avoid misreads
      if (v) { hits = v === last ? hits + 1 : 1; last = v; if (hits >= 2) { stop(); onCode(v); return; } }
    } catch (e) { /* frame not ready */ }
    setTimeout(loop, 120);
  };
  const stop = () => { if (stopped) return; stopped = true; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  loop();
  const track = stream.getVideoTracks()[0];
  const torch = !!track.getCapabilities?.().torch;
  return { stop, torch, setTorch: on => track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}) };
}

const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };

// Products already looked up stay on the phone: a second scan of the same product is instant.
const CACHE_KEY = "offCache", CACHE_MAX = 300;
function cacheGet(ean) { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}")[ean] || null; } catch { return null; } }
function cachePut(ean, v) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); delete c[ean]; c[ean] = v;
    const keys = Object.keys(c); for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete c[k];
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch { /* storage full or blocked: no cache */ }
}

import { microOff } from "./micro.js";
const FIELDS = "product_name,product_name_fr,generic_name_fr,brands,nutriments,serving_quantity,serving_size,quantity,product_quantity,product_quantity_unit,categories_tags";
// Open Food Facts sometimes leaves a request hanging for 10 s or more. "Hedged" requests: if the first
// server is silent after a moment, ask a second address of the same database too; the first answer wins.
const HOSTS = ["https://world.openfoodfacts.org", "https://fr.openfoodfacts.org", "https://world.openfoodfacts.org"];
const HEDGE_MS = [0, 2000, 4500], TIMEOUT_MS = 15000;
function fetchProduct(ean) {
  const ctrls = [];
  return new Promise((resolve, reject) => {
    let done = false, failed = 0;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(to); timers.forEach(clearTimeout); ctrls.forEach(c => c.abort()); fn(v); };
    const start = i => {
      if (done) return;
      const c = new AbortController(); ctrls.push(c);
      fetch(`${HOSTS[i]}/api/v2/product/${ean}.json?fields=${FIELDS}`, { headers: { Accept: "application/json" }, signal: c.signal })
        .then(async res => {
          if (res.status === 404) return finish(resolve, null);
          if (!res.ok) throw new Error("off_" + res.status);
          const j = await res.json();
          finish(resolve, j.status === 1 && j.product ? j.product : null);
        })
        .catch(e => { if (done) return; if (++failed >= HOSTS.length) finish(reject, e); else start(Math.min(HOSTS.length - 1, ctrls.length)); });
    };
    const timers = HEDGE_MS.map((ms, i) => setTimeout(() => { if (ctrls.length <= i) start(i); }, ms));
    const to = setTimeout(() => finish(reject, new Error("off_timeout")), TIMEOUT_MS);
  });
}

export async function lookupBarcode(code) {
  const clean = String(code).replace(/\D/g, "");
  if (clean.length < 8) return null;
  const hit = cacheGet(clean); if (hit?.fv != null) return asSprout(hit);
  // kept before the fruit and vegetable share was read: asked again, the old copy only serves offline
  let p; try { p = await fetchProduct(clean); } catch (e) { if (hit) return asSprout(hit); throw e; }
  if (!p) return null;
  const r = parseProduct(clean, p);
  cachePut(clean, r);
  return r;
}

// sprouted seeds (Germ'line, alfalfa…): eaten by the handful, in grams, whatever the database says
export const SPROUTS = { test: n => /germ['’]?\s?line|germ(e|é|ée)s?(?![a-z])|graines? (à|a) germer|alfalfa|luzerne|pousses? de (radis|brocoli|poireau|moutarde|tournesol|alfalfa|luzerne|fenugrec|lentilles?|pois)/i.test(n) && !/flocon|farine|poudre|huile|pain|germes? de bl[eé]|soja|mungo/i.test(n) };
// bean sprouts (soja, mungo) are eaten by the 100 g like any vegetable: 100 g = 1 portion, not the 20 g handful rule
export const BEAN_SPROUTS = /(pousses?|germes?) de (soja|haricots? mungo)|soja germ|mungo germ/i;

// Fruit & vegetable portions per 100 g (or 100 ml), from the share printed on the label or estimated from the ingredients.
// Same rules as the base foods: potatoes, corn, pulses, nuts and olives don't count, nor do jams, sweets, oils and condiments.
const FV_NO = new Set(["potatoes", "potato-preparations", "mashed-potatoes", "gnocchi", "fries", "frozen-fries", "chips-and-fries", "crisps", "salty-snacks", "corn", "sweet-corn", "canned-sweet-corn", "pulses", "legume-seeds", "pulse-seeds", "lentils", "chickpeas", "hummus", "soybeans", "soy-products", "tofu", "meat-alternatives", "milk-substitutes", "plant-based-milk-alternatives", "nuts", "nuts-and-their-products", "chestnuts", "coconuts", "coconut-milks", "olives", "table-olives", "olive-tree-products", "vegetable-fats", "vegetable-oils", "fats", "ketchup", "mustards", "mayonnaises", "vinegars", "jams", "fruit-jams", "marmalades", "sweet-spreads", "sweet-snacks", "confectioneries", "chocolates", "ice-creams-and-sorbets", "breakfast-cereals", "syrups", "alcoholic-beverages", "dried-products-to-be-rehydrated", "dehydrated-soups", "culinary-plants", "spices", "aromatic-herbs"]);
const FV_YES = ["vegetables", "canned-vegetables", "frozen-vegetables", "fresh-vegetables", "fruits", "fresh-fruits", "frozen-fruits", "compotes", "dried-fruits"];
// vegetables cooked in a sauce (à la provençale, ratatouille, à la crème…): half a 380 g tin = 1 portion, not nearly 2
const COOKED_VEG = /^(ratatouille|prepared-(?!salad|meat|fish|seafood|meal|potato|pulse|lentil|legume|bean).*)$/;
export function fvOf(n, tags, prepared) {
  const c = new Set((tags || []).map(t => String(t).replace(/^en:/, "")));
  if (prepared || [...c].some(t => FV_NO.has(t))) return { fv: 0 };
  const read = ["fruits-vegetables-legumes_100g", "fruits-vegetables-nuts_100g", "fruits-vegetables-legumes-estimate-from-ingredients_100g", "fruits-vegetables-nuts-estimate-from-ingredients_100g"].map(k => n[k]).find(v => v != null && v !== "");
  const pct = read != null ? Math.min(100, num(read)) : FV_YES.some(t => c.has(t)) ? 90 : c.has("fruit-juices") ? 100 : 0;
  if (pct < 15) return { fv: 0 };
  const drink = c.has("beverages") && !c.has("soups");
  if (drink) return pct >= 50 ? { fv: pct / 100 / 1.5, juice: true } : { fv: 0 }; // a 150 ml glass = 1 portion
  const cooked = !c.has("soups") && !c.has("grated-carrots") && [...c].some(t => COOKED_VEG.test(t));
  return { fv: pct / 100 * (c.has("dried-fruits") ? 3.3 : cooked ? 0.5 : 1.1) };
}
// every product kept on the phone, for the past entries
export function cachedProducts() { try { return Object.values(JSON.parse(localStorage.getItem(CACHE_KEY) || "{}")); } catch { return []; } }

const asSprout = r => r && !r.sprout && SPROUTS.test(r.name || "") ? { ...r, portion: 20, sq: 0, serving: { n: "poignée", g: 20 }, prepared: false, liquid: false, sprout: true } : r;

export function parseProduct(clean, p) {
  const n = p.nutriments || {};
  // values "as sold" per 100 g; many stocks, soups and powders only have them "as prepared" (per 100 ml once diluted)
  const read = sfx => {
    let kcal = num(n["energy-kcal" + sfx]);
    if (!kcal && n["energy-kj" + sfx]) kcal = num(n["energy-kj" + sfx]) / 4.184;
    if (!kcal && n["energy" + sfx]) kcal = num(n["energy" + sfx]) / 4.184; // kJ → kcal
    const v = { kcal, p: num(n["proteins" + sfx]), g: num(n["carbohydrates" + sfx]), l: num(n["fat" + sfx]) };
    return v.kcal || v.p || v.g || v.l ? v : null;
  };
  const sold = read("_100g"), prep = sold ? null : read("_prepared_100g"), v = sold || prep || { kcal: 0, p: 0, g: 0, l: 0 };
  const kcal = v.kcal;
  // whole package in g or ml: "1 L", "33 cl", "4 x 125 g" → 1000, 330, 500
  let pack = num(p.product_quantity);
  if (!pack) {
    const m = String(p.quantity || "").replace(",", ".").match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|l|cl|ml)\b/i);
    if (m) pack = (m[1] ? num(m[1]) : 1) * num(m[2]) * ({ kg: 1000, l: 1000, cl: 10 }[m[3].toLowerCase()] || 1);
  }
  const title = p.product_name_fr || p.product_name || p.generic_name_fr || "", brand = (p.brands || "").split(",")[0].trim();
  const name = [title, brand].filter(Boolean).join(" · ");
  return asSprout(parseRest());
  function parseRest() { return {
    ean: clean,
    name: name || "Produit " + clean,
    title: title || name || "Produit " + clean, brand,
    kcal, p: v.p, g: v.g, l: v.l,
    portion: Math.round(num(p.serving_quantity)) || (prep ? 250 : 100),
    sq: num(p.serving_quantity),
    serving: servingUnit(p.serving_size, num(p.serving_quantity)),
    complete: !!kcal && (n.proteins_100g != null || n.proteins_prepared_100g != null),
    empty: !sold && !prep,
    prepared: !!prep,
    pack: pack > 0 && pack <= 10000 ? Math.round(pack) : 0,
    liquid: /^(l|cl|ml)$/i.test(p.product_quantity_unit || "") || /\d\s*(l|cl|ml)\b/i.test(p.quantity || ""),
    source: "off",
    ...fvOf(n, p.categories_tags, !!prep),
    ...(microOff(n) ? { mi: microOff(n) } : {}),
  }; }
}

// "1 tranche (35 g)", "2 biscuits (25 g)", "35 g" → { n: "tranche", g: 35 } ; only when it names a piece
function servingUnit(txt, sq) {
  const t = String(txt || "").trim(); if (!t) return null;
  // both "1 tranche (35 g)" and "35 g (1 tranche)"
  const s = t.replace(/,/g, "."), gm = s.match(/(\d+(?:\.\d+)?)\s*(g|ml)\b/i);
  const rest = (gm ? s.replace(gm[0], " ") : s).replace(/[()=]/g, " ").trim().replace(/\.$/, "");
  const m = rest.match(/^(\d+(?:\.\d+)?|½)?\s*([a-zàâçéèêëîïôûùüÿœ' -]+?)\s*$/i);
  if (!m) return null;
  const count = m[1] === "½" ? 0.5 : m[1] ? num(m[1]) : 1, g = (gm ? num(gm[1]) : sq) / (count || 1);
  let name = m[2].trim().toLowerCase().replace(/^(de|d')\s*/, "");
  if (!name || /^(portion|portions|serving|servings|g|gr|grs?|grams?|grammes?|ml|millilitres?|cl|l|par|pour)$/.test(name)) return null;
  if (count > 1) name = name.replace(/aux$/, "au").replace(/([^s])s$/, "$1");
  return g > 0 ? { n: name.slice(0, 30), g: Math.round(g * 10) / 10 } : null;
}

// Text search in Open Food Facts: the search engine gives the most scanned products (fast, no strict rate limit),
// then each product's values come from the product API (kept in the same cache as scans).
const SEARCH_CACHE = new Map();
// "Pâte à tarte sablée" → "pate tarte sablee": no accents, no case, no little words (the engine finds nothing with "à")
const STOP = new Set(["a", "au", "aux", "de", "des", "du", "d", "l", "la", "le", "les", "en", "et", "avec", "pour", "un", "une", "sans"]);
const offWords = q => q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w));
async function offHits(q, signal) {
  const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=12&sort_by=-unique_scans_n&langs=fr&fields=code,product_name`, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) throw new Error("off_" + res.status);
  return ((await res.json()).hits || []).map(h => String(h.code || "").replace(/\D/g, "")).filter(c => c.length >= 8);
}
export async function searchProducts(q, signal) {
  const words = offWords(q), key = words.join(" "); if (key.length < 3) return [];
  if (SEARCH_CACHE.has(key)) return SEARCH_CACHE.get(key);
  let codes = await offHits(key, signal);
  // few results with several words: also try each word left out (a typo or an extra word no longer blocks everything)
  if (codes.length < 4 && words.length > 1) {
    const subs = words.length <= 4 ? words.map((_, i) => words.filter((__, j) => j !== i).join(" ")) : [];
    const more = await Promise.all(subs.filter(x => x.length >= 3).map(x => offHits(x, signal).catch(() => [])));
    // a product found by several of these searches first
    const cnt = new Map(); for (const list of more) for (const c of list.slice(0, 8)) cnt.set(c, (cnt.get(c) || 0) + 1);
    codes = [...codes, ...[...cnt.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0])];
  }
  codes = [...new Set(codes)].slice(0, 10);
  const found = await Promise.all(codes.map(c => lookupBarcode(c).catch(() => null)));
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  const out = found.filter(r => r && !r.empty && r.kcal > 0);
  SEARCH_CACHE.set(key, out);
  return out;
}
