import "./style.css";
import { STARTER_DISHES, FOODS, CATS, MEALS, IDEAS, ACTS, INTENSITY, EX, SESSIONS, sessSec, isRest, DEFAULTS, SEASON, EQUIP } from "./data.js";
// Claude SDK is loaded on first use so the app opens fast.
let aiMod = null;
const AI = () => {
  if (!aiMod) aiMod = import("./ai.js").catch(e => {
    aiMod = null;
    // after an update the old code chunk no longer exists: reload once to get the new version
    if (navigator.onLine && !sessionStorage.getItem("aiReload")) { sessionStorage.setItem("aiReload", "1"); flushSave(); keepDishDraft(); location.reload(); }
    throw e;
  });
  return aiMod;
};
// a dish being written survives a reload of the app (it is reopened on start)
function keepDishDraft() { try { if (DD && $("#dishEd")) localStorage.setItem("dishDraft", JSON.stringify({ at: Date.now(), dd: { ...DD, claude: undefined, imp: null, busy: false, top: false, msg: "", aiFile: null, aiBusy: false } })); } catch { /* storage full */ } }
function restoreDishDraft() {
  try {
    const raw = localStorage.getItem("dishDraft"); if (!raw) return; localStorage.removeItem("dishDraft");
    const { at, dd } = JSON.parse(raw); if (!dd || Date.now() - at > 6 * 3600e3) return;
    DD = { ...dd, msg: "Ton plat en cours a été gardé : tu peux continuer." }; showDish();
  } catch { /* bad draft */ }
}
const aiMessage = async e => { try { return (await AI()).aiMessage(e); } catch (x) { return "Pas de connexion internet. Réessaie quand tu es en ligne."; } };
import { canScanLive, startScanner, lookupBarcode, searchProducts, cachedProducts, SPROUTS, BEAN_SPROUTS } from "./barcode.js";
import { libraSupported, weighLibra, openLibra, LIBRA_STEPS, NAB } from "./libra.js";
import { MICRO, microRef, microVal, plantsOf, isFermented } from "./micro.js";
import { SOURCES } from "./sources.js";
import { hasToken, canSend, canWeigh, weighIns, sendMeal, deleteMeals, loadGis, gisReady, connect as watchConnect, revoke as watchRevoke, exercises as watchExercises, dayTotals as watchTotals, stepWindows as watchSteps } from "./watch.js";

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r0 = n => Math.round(Number(n) || 0);
const r1 = n => Math.round((Number(n) || 0) * 10) / 10;
const num = (v, d = 0) => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, "0");
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); };
const TODAY = () => keyOf(new Date());
const clone = o => JSON.parse(JSON.stringify(o));
const fmtDate = k => dateOf(k).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/* ---------- state + storage (this phone only) ---------- */
const LS_KEY = "coach-recompo-v1";
const S = { date: TODAY(), tab: "jour", days: {}, foods: {}, measures: {}, base: {}, settings: { ...DEFAULTS }, lastBackup: null, sessFilter: "all" };
const emptyDay = k => ({ date: k, entries: [], acts: [], water: 0 });
const day = (k = S.date) => S.days[k] || emptyDay(k);
const ensureDay = (k = S.date) => S.days[k] || (S.days[k] = emptyDay(k));

// every day always has entries and acts arrays (old or hand-edited backups may not)
const normDays = days => { const out = {}; for (const [k, d] of Object.entries(days || {})) if (d && typeof d === "object") out[k] = { date: k, water: 0, ...d, entries: Array.isArray(d.entries) ? d.entries : [], acts: Array.isArray(d.acts) ? d.acts : [] }; return out; };
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(LS_KEY);
    if (raw == null) return;
    const o = JSON.parse(raw);
    if (!o || typeof o !== "object") throw new Error("empty");
    S.days = normDays(o.days); S.foods = o.foods || {}; S.measures = o.measures || {}; S.base = o.base || {};
    S.settings = { ...DEFAULTS, ...(o.settings || {}) }; S.lastBackup = o.lastBackup || null;
  } catch (e) {
    // never overwrite data we could not read: keep a copy and stop saving until it is sorted out
    S.loadFailed = true;
    try { if (raw) localStorage.setItem(LS_KEY + ".illisible-" + Date.now(), raw); } catch {}
  }
}

/* ---------- dish photos live in IndexedDB (much more room than localStorage) ----------
   A dish keeps "idb:<id>" in its photo field; the pictures are loaded in memory at start.
   A new photo stays in localStorage until IndexedDB has really stored it, so nothing is lost. */
const PHOTOS = new Map(), PH_BUSY = new Set();
let phDbP = null;
function phDb() {
  if (!phDbP) phDbP = new Promise((res, rej) => {
    if (!("indexedDB" in self)) return rej(new Error("no idb"));
    const r = indexedDB.open("coach-recompo-photos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("p");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("idb blocked")); // the app open elsewhere with an old version: don't wait forever
  }).catch(e => { phDbP = null; throw e; });
  return phDbP;
}
const phTx = async (mode, fn) => { const db = await phDb(); return new Promise((res, rej) => { const tx = db.transaction("p", mode), st = tx.objectStore("p"), out = fn(st); tx.oncomplete = () => res(out.result); tx.onerror = tx.onabort = () => rej(tx.error); }); };
const ph = v => typeof v === "string" && v.startsWith("idb:") ? PHOTOS.get(v.slice(4)) || "" : v || "";
// move new data-URL photos out of localStorage once IndexedDB has them
function stashPhotos() {
  for (const f of Object.values(S.foods)) {
    const data = f.photo;
    if (typeof data !== "string" || !data.startsWith("data:image/") || PH_BUSY.has(data)) continue;
    PH_BUSY.add(data);
    const id = uid();
    phTx("readwrite", st => st.put(data, id)).then(() => {
      PHOTOS.set(id, data);
      for (const g of Object.values(S.foods)) if (g.photo === data) g.photo = "idb:" + id;
      save();
    }).catch(() => {}).finally(() => PH_BUSY.delete(data));
  }
}
async function loadPhotos() {
  try {
    const [keys, vals] = await Promise.all([phTx("readonly", st => st.getAllKeys()), phTx("readonly", st => st.getAll())]);
    keys.forEach((k, i) => PHOTOS.set(k, vals[i]));
    // pictures of deleted dishes are removed
    const used = new Set(Object.values(S.foods).map(f => String(f.photo || "")).filter(p => p.startsWith("idb:")).map(p => p.slice(4)));
    const orphans = keys.filter(k => !used.has(k));
    if (orphans.length) await phTx("readwrite", st => { orphans.forEach(k => st.delete(k)); return {}; });
    orphans.forEach(k => PHOTOS.delete(k));
  } catch {}
}
// photos written out in full, for export files
const foodsWithPhotos = () => Object.fromEntries(Object.entries(S.foods).map(([id, f]) => [id, f.photo ? { ...f, photo: ph(f.photo) || undefined } : f]));
let saveT, savePending = false;
function writeNow() {
  clearTimeout(saveT); savePending = false;
  if (S.loadFailed) return;
  stashPhotos();
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ days: S.days, foods: S.foods, measures: S.measures, base: S.base, settings: S.settings, lastBackup: S.lastBackup }));
    if (S.saveFailed) { S.saveFailed = false; renderBanner(); }
  } catch (e) {
    if (!S.saveFailed) { S.saveFailed = true; renderBanner(); }
  }
}
let celeQ = false;
function save() {
  // after any change, check for goals reached / new badges (once, after the current action)
  if (!celeQ) { celeQ = true; setTimeout(() => { celeQ = false; celebrate(); }, 0); }
  clearTimeout(saveT); savePending = true;
  saveT = setTimeout(writeNow, 150);
  askPersist();
}
// write right away when the app is hidden or closed (Android may freeze it before the timer runs)
function flushSave() { if (savePending) writeNow(); }
document.addEventListener("visibilitychange", () => { if (document.hidden) flushSave(); });
addEventListener("pagehide", flushSave);
// another tab or window of the app changed the data: reload it instead of overwriting it later
addEventListener("storage", e => { if (e.key === LS_KEY && e.newValue && !savePending) { load(); renderAll(); toast("Données mises à jour depuis une autre fenêtre"); } });
let persistAsked = false;
function askPersist() { if (persistAsked) return; persistAsked = true; navigator.storage?.persist?.().catch(() => {}); }
const saveDay = () => save();

/* ---------- calculations ---------- */
// Net calories (above resting), like sports watches: the resting part is already in the daily target.
const actKcal = (met, min) => r0(Math.max(0, met - 1) * 3.5 * S.settings.weight / 200 * min);
// fruit & veg portions of an entry for the daily goal: rounded up to the next half (0,2 → 0,5 ; 0,8 → 1), crumbs (< 0,1) ignored
const fvCount = e => { const v = (e.fv || 0) * num(e.qty, 1); return v < 0.1 ? 0 : Math.ceil(v * 2 - 1e-6) / 2; };
// nuts now count (a 20 g handful = 1 portion): entries noted before keep their old 0, so fill them in once
const NUT_RX = /^(amandes?|noix|noix de cajou|noisettes?|pistaches?|noix de p[eé]can|noix du br[eé]sil|noix de macadamia)\b(?! de coco)/i;
// sprouted seeds (Germ'line…) once saved in ml or by 100 g: a portion is a 20 g handful
// and a 20 g handful counts as 1 portion of vegetables (version 3): foods, past entries and dish ingredients are filled in once
const SPROUT_FV = 0.05; // portions per gram
function migrateSprouts() {
  if (S.settings.sproutFix >= 4) return;
  if (S.settings.sproutFix === 3) { fixBeanSprouts(); S.settings.sproutFix = 4; return; }
  if (!(S.settings.sproutFix >= 2)) for (const [id, b] of Object.entries(S.base || {})) {
    if (!b?.name || !SPROUTS.test(b.name) || (!b.ml && num(b.grams) > 0 && num(b.grams) <= 50)) continue;
    const g0 = num(b.grams) || 100, k = 20 / g0;
    S.base[id] = { ...b, grams: 20, portion: "1 poignée (20 g)", unitSet: true, kcal: r0(num(b.kcal) * k), p: r1(num(b.p) * k), g: r1(num(b.g) * k), l: r1(num(b.l) * k), fv: r1(num(b.fv) * k) };
    delete S.base[id].ml;
  }
  S.settings.sproutFix = 3;
  for (const b of Object.values(S.base || {})) if (b?.name && SPROUTS.test(b.name) && num(b.grams) > 0) b.fv = r1(num(b.grams) * SPROUT_FV);
  const ings = l => { for (const it of l || []) if (it?.b && SPROUTS.test(it.name || "")) it.b.fv = SPROUT_FV; };
  for (const f of Object.values(S.foods)) ings(f.ings);
  for (const d of Object.values(S.days)) for (const e of d.entries || []) {
    ings(e.dish?.ings);
    if (!SPROUTS.test(e.name || "")) continue;
    const a = entryAmount(e); if (a && !a.ml) e.fv = r1(a.g0 * SPROUT_FV);
  }
  S.settings.sproutFix = 4;
}
// version 3 counted bean sprouts (soja, mungo) like the small seeds: back to a vegetable, 100 g = 1 portion (1,1 per 100 g)
const BEAN_FV = 0.011;
function fixBeanSprouts() {
  for (const b of Object.values(S.base || {})) if (b?.name && BEAN_SPROUTS.test(b.name) && num(b.grams) > 0) b.fv = r1(num(b.grams) * BEAN_FV);
  const ings = l => { for (const it of l || []) if (it?.b && BEAN_SPROUTS.test(it.name || "")) it.b.fv = BEAN_FV; };
  for (const f of Object.values(S.foods)) ings(f.ings);
  for (const d of Object.values(S.days)) for (const e of d.entries || []) {
    ings(e.dish?.ings);
    if (!BEAN_SPROUTS.test(e.name || "")) continue;
    const a = entryAmount(e); if (a && !a.ml) e.fv = r1(a.g0 * BEAN_FV);
  }
}
// "Graines et noix" (version 1): base foods whose saved category was the old one, and your own seeds, nuts and sprouted seeds, move there once
const SEED_OLD = { amandes: "fruit", germees: "veg", gcourge: "snack", gchia: "snack", glin: "snack", gtournesol: "snack", noix: "fruit", noisettes: "fruit", pistaches: "fruit", cajou: "fruit" };
const SEED_RX = /\b(graines?|pignons?|p[eé]pites? de courge|s[eé]same|chia|chanvre)\b|^(amandes?|noix|noisettes?|pistaches?|cajou|cacahu[eè]tes?|macadamia)\b/i;
const NOT_SEED_RX = /poudre|beurre|pur[eé]e|huile|lait|boisson|p[aâ]te|farine|coco|tahin|pain|barre|biscuit|granola|muesli|chocolat|cr[eè]me|yaourt|g[aâ]teau|cookie/i;
function migrateSeeds() {
  if (S.settings.seedCat) return; S.settings.seedCat = 1;
  for (const [id, b] of Object.entries(S.base || {})) {
    if (!b) continue;
    if (SEED_OLD[id]) { if (b.cat === SEED_OLD[id]) b.cat = "graine"; continue; }
    const n = b.name || "";
    if (b.custom && b.cat !== "plat" && !BEAN_SPROUTS.test(n) && (SPROUTS.test(n) || (SEED_RX.test(n) && !NOT_SEED_RX.test(n)))) b.cat = "graine";
  }
}
// fruit and vegetable portions of an Open Food Facts product for g grams: a juice counts for 1 at most
const offFv = (r, g) => SPROUTS.test(r.name || "") ? r1(g * SPROUT_FV) : BEAN_SPROUTS.test(r.name || "") ? r1(g * BEAN_FV) : r1(r.juice ? Math.min(1, g / 100 * num(r.fv)) : g / 100 * num(r.fv));
// products from Open Food Facts were all saved with 0 portion: foods, dishes and past entries still at 0 are filled in once.
// A product not reached (offline) is tried again at the next opening.
async function migrateOffFv() {
  if (S.settings.offFv) return;
  const bases = Object.entries(S.base || {}).filter(([, b]) => b?.ean && !(num(b.fv) > 0));
  const eaten = new Set(Object.values(S.days).flatMap(d => (d.entries || []).filter(e => !(e.fv > 0)).map(e => lc(e.name))));
  const names = r => [r.name, r.title, r.brand && `${r.title} (${r.brand})`].filter(Boolean).map(lc);
  const eans = [...new Set([...bases.map(([, b]) => b.ean), ...cachedProducts().filter(r => names(r).some(n => eaten.has(n))).map(r => r.ean)])];
  const got = new Map(); let miss = 0;
  for (const ean of eans) { try { const r = await lookupBarcode(ean); if (r && r.fv == null) miss++; else if (r) got.set(ean, r); } catch { miss++; } }
  const byName = new Map(), byId = new Map();
  for (const r of got.values()) if (offFv(r, 100) > 0) for (const n of names(r)) byName.set(n, r);
  for (const [id, b] of bases) {
    const r = got.get(b.ean); if (!r || !(offFv(r, 100) > 0) || S.base[id] !== b || num(b.fv) > 0) continue;
    byId.set(id, r); byName.set(lc(b.name), r);
    if (num(b.grams) > 0) b.fv = offFv(r, num(b.grams));
  }
  // portions added to a dish by its ingredients
  const ings = l => { let add = 0; for (const it of l || []) {
    const r = it?.b && it.unit !== "x" && !(it.b.fv > 0) && (byId.get(it.src) || byName.get(lc(it.name))); if (!r) continue;
    it.b.fv = offFv(r, 100) / 100; add += it.b.fv * num(it.amount);
  } return add; };
  const dishes = new Map(); let n = 0;
  for (const f of Object.values(S.foods)) { const was = num(f.fv), add = ings(f.ings) / Math.max(1, num(f.serv, 1)); if (add > 0) { f.fv = r1(was + add); dishes.set(lc(f.name), { was, add }); } }
  for (const d of Object.values(S.days)) for (const e of d.entries || []) {
    const old = num(e.fv);
    if (e.dish?.ings?.length) e.fv = r1(old + ings(e.dish.ings) / Math.max(1, num(e.dish.serv, 1)));
    else if (dishes.has(lc(e.name))) { const x = dishes.get(lc(e.name)); if (Math.abs(old - x.was) < 0.06) e.fv = r1(old + x.add); }
    else if (!(old > 0)) {
      const r = byName.get(lc(e.name)), a = r && entryAmount(e); if (!a) continue;
      // same name but other calories: another food
      const k = num(r.kcal) * a.g0 / 100; if (k > 0 && Math.abs(num(e.kcal) - k) > Math.max(8, k * .2)) continue;
      e.fv = offFv(r, a.g0);
    }
    if (num(e.fv) !== old) n++;
  }
  if (!miss) S.settings.offFv = 1;
  save();
  if (n || byId.size) renderAll();
  if (n) toast(`Fruits et légumes de tes produits recalculés : ${n} aliment${n > 1 ? "s" : ""} corrigé${n > 1 ? "s" : ""}`);
}
function migrateNuts() {
  if (S.settings.nutFv) return; S.settings.nutFv = 1;
  for (const d of Object.values(S.days)) for (const e of d.entries || []) {
    if ((e.fv || 0) > 0 || !NUT_RX.test(e.name || "") || /poudre|beurre|pur[eé]e|lait|p[aâ]te/i.test(e.name)) continue;
    const a = entryAmount(e); if (a && !a.ml) e.fv = r1(a.g0 / 20);
  }
}
function totals(d) {
  const t = { kcal: 0, p: 0, g: 0, l: 0, fv: d.fvAdj || 0 };
  for (const e of d.entries || []) { const q = num(e.qty, 1); t.kcal += e.kcal * q; t.p += e.p * q; t.g += e.g * q; t.l += e.l * q; t.fv += fvCount(e); }
  t.fv = Math.max(0, t.fv);
  return t;
}
function targets(d) {
  const s = S.settings;
  const act = (d.acts || []).reduce((a, x) => a + (x.kcal || 0), 0);
  const base = r0(s.bmr * s.factor - s.deficit), sport = s.sportOn !== false;
  // with the watch: how much more than a usual day you really burned. A sync only adds: never less than the activities
  // (the watch's workouts and walks included), and a calmer day than usual takes nothing away.
  const shift = sport ? watchShift(d) : null;
  const burn = shift == null ? act : Math.max(act, shift);
  const kcal = base + (sport ? r0(burn * s.actShare / 100) : 0);
  const p = r0(s.protPerKg * s.weight);
  const mac = k => { const l = r0(k * s.fatPct / 100 / 9); return { l, g: Math.max(0, r0((k - p * 4 - l * 9) / 4)) }; };
  const { g, l } = mac(kcal), b = mac(base);
  return { kcal, p, g, l, base, act, burn, sport, shift, bonus: { kcal: kcal - base, g: g - b.g, l: l - b.l } };
}
function defaultMeal() { const h = new Date().getHours(); return h < 10 ? "pdj" : h < 15 ? "dej" : h < 18 ? "gouter" : "diner"; }
const mealLabel = m => MEALS.find(x => x[0] === m)[1];
// Base foods = the shipped list with the user's edits applied, plus foods she added. Hidden ones are left out.
function baseFoods(withHidden = false) {
  const out = FOODS.map(f => S.base[f.id] ? { ...f, ...S.base[f.id], id: f.id, edited: Object.keys(S.base[f.id]).some(k => !["hidden", "hiddenOnly", "units", "pack", "ml", "unitSet", "cat"].includes(k)) } : f);
  for (const [id, f] of Object.entries(S.base)) if (f.custom) out.push({ ...f, id });
  return withHidden ? out : out.filter(f => !f.hidden);
}
function allFoods() {
  const mine = Object.entries(S.foods).map(([id, f]) => ({ ...f, id: "mes:" + id, cat: "mes" }));
  return [...mine, ...baseFoods().filter(f => !S.foods[f.id])];
}
// What you usually have at this meal: last 6 weeks, more weight to recent days. Not what's already in it today.
function habitFoods(meal) {
  const today = TODAY(), from = addDays(today, -45), score = new Map(), last = new Map();
  for (const k of Object.keys(S.days).sort()) {
    if (k < from) continue;
    const w = 1 - (dateOf(today) - dateOf(k)) / 864e5 / 60;
    for (const e of S.days[k].entries || []) {
      if (e.meal !== meal) continue;
      const key = e.name.toLowerCase();
      const cur = score.get(key) || { s: 0, n: 0 }; cur.s += w; cur.n++; score.set(key, cur); last.set(key, e);
    }
  }
  const now = new Set(day(today).entries.filter(e => e.meal === meal).map(e => e.name.toLowerCase()));
  return [...score.entries()].filter(([k, v]) => v.n >= 2 && !now.has(k)).sort((a, b) => b[1].s - a[1].s).slice(0, 15).map(([key, v]) => {
    const e = last.get(key), a = entryAmount(e);
    return { id: "rec:" + key, name: e.name, portion: e.portion, kcal: e.kcal, p: e.p, g: e.g, l: e.l, fv: e.fv || 0, cat: "hab", times: v.n, lastQ: num(e.qty, 1),
      ...(a ? { grams: a.g0, ml: a.ml, ...(e.unitSet ? { unitSet: true } : {}) } : {}), ...(e.pack ? { pack: e.pack } : {}) };
  });
}
function recentFoods() {
  const seen = new Set(), out = [];
  for (const k of Object.keys(S.days).sort().reverse()) {
    for (const e of [...(S.days[k].entries || [])].reverse()) {
      const key = e.name.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
      const a = entryAmount(e);
      out.push({ id: "rec:" + key, name: e.name, portion: e.portion, kcal: e.kcal, p: e.p, g: e.g, l: e.l, fv: e.fv || 0, cat: "recent", lastQ: num(e.qty, 1), ...(a ? { grams: a.g0, ml: a.ml, ...(e.unitSet ? { unitSet: true } : {}) } : {}), ...(e.pack ? { pack: e.pack } : {}) });
      if (out.length >= 20) return out;
    }
  }
  return out;
}
// grams (or ml) in one portion of an entry, from what was saved or from its portion text ("250 ml", "1 bol (300 g)")
const DRINKY = /(soupe|velout|potage|bouillon|gaspacho|moulin[eé] de|jus |^jus|lait|boisson|smoothie|nectar|limonade|sirop|soda|th[eé] glac|kombucha|k[eé]fir|eau )/i;
const isMl = (name, ml, unitSet) => unitSet ? !!ml : !!ml || DRINKY.test(String(name || ""));
function entryAmount(e) {
  if (e.g0 > 0) return { g0: e.g0, ml: isMl(e.name, e.ml, e.unitSet) };
  const m = String(e.portion || "").replace(",", ".").match(/(\d+(?:\.\d+)?)\s*(g|ml|cl|l)(?![a-zà-ÿœ])/i);
  if (!m) return null;
  const u = m[2].toLowerCase(), g0 = num(m[1]) * (u === "cl" ? 10 : u === "l" ? 1000 : 1);
  return g0 > 0 ? { g0, ml: e.unitSet ? !!e.ml : u !== "g" || DRINKY.test(String(e.name || "")) } : null;
}
const FRACS = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, "tout"]];
function addEntry(meal, f, qty = 1) {
  const gr = num(f.grams), ml = !!f.ml || /\d\s*(ml|cl|l)(?![a-zà-ÿœ])/i.test(f.portion || "");
  ensureDay().entries.push({ id: uid(), meal, name: String(f.name).slice(0, 120), portion: String(f.portion || "").slice(0, 120), qty, kcal: r0(f.kcal), p: r1(f.p), g: r1(f.g), l: r1(f.l), fv: r1(f.fv || 0),
    ...(gr > 0 ? { g0: gr, ml } : {}), ...(num(f.pack) > 0 ? { pack: r0(f.pack) } : {}), ...(f.mi ? { mi: f.mi } : {}) });
  pnNoteUse(f);
  saveDay(); renderAll();
}
/* ---------- after a meal: offer to take what was used out of the garde-manger ----------
   PNU.ids: pantry items found in what was just noted; PNU.off: the ones unticked */
const PNU = { ids: [], off: new Set() };
function pnNoteUse(f) {
  if (!pantry().length) return;
  const dish = f.ings?.length ? f : Object.values(S.foods).find(d => d.ings?.length && lc(d.name) === lc(f.name));
  const names = dish ? dish.ings.map(it => it.name) : [f.name];
  for (const n of names) {
    const x = pantryHas(n); if (!x || PNU.ids.includes(x.id)) continue;
    PNU.ids.push(x.id); if (x.t === "epices") PNU.off.add(x.id);
  }
}
function renderPnUse() {
  const el = $("#pnUse"); if (!el) return;
  const items = PNU.ids.map(id => pantry().find(x => x.id === id)).filter(Boolean);
  el.hidden = !items.length; if (el.hidden) return;
  const on = items.filter(x => !PNU.off.has(x.id)).length;
  el.innerHTML = `<div class="card-h"><h2>🏠 Utilisé du garde-manger${helpQ("pnuse")}</h2></div>
    <div class="pn-list">${items.map(x => `<button class="chip" data-act="pnu-tog" data-id="${esc(x.id)}" aria-pressed="${!PNU.off.has(x.id)}">${esc(x.n)}${pnQ(x) > 1 ? ` <span class="num">×${pnQ(x)}</span>` : ""}</button>`).join("")}</div>
    <div class="row"><button class="btn primary sm" data-act="pnu-ok" ${on ? "" : "disabled"}>Retirer${on ? ` (${on})` : ""}</button><button class="btn ghost sm" data-act="pnu-no">Non merci</button></div>`;
}
function pnUseApply() {
  const gone = [];
  for (const id of PNU.ids) {
    if (PNU.off.has(id)) continue;
    const list = pantry(), x = list.find(y => y.id === id); if (!x) continue;
    if (pnQ(x) > 1) x.q = pnQ(x) - 1;
    else { S.settings.pantry = list.filter(y => y !== x); gone.push(x.n); if (!shopExtra().some(y => !y.done && norm(y.n) === norm(x.n))) shopExtra().push({ id: uid(), n: x.n }); }
  }
  PNU.ids = []; PNU.off = new Set(); save(); renderPnUse(); renderPantry();
  toast(gone.length ? `Garde-manger mis à jour. Fini${gone.length > 1 ? "s" : ""}, ajouté${gone.length > 1 ? "s" : ""} aux courses : ${gone.join(", ")}` : "Garde-manger mis à jour");
}
// a new activity noted by hand: the watch was on the wrist by default (its calories are then already counted)
const wornDefault = () => watchOn() && !(S.date < S.settings.watch.since);
function logAct(name, min, met, type, actId) {
  ensureDay().acts.push({ id: uid(), actId, name, min, kcal: actKcal(met, min), kcalMode: "auto", type, renfo: type === "muscle", ...(wornDefault() ? { worn: true } : {}) });
  saveDay(); renderAll();
}

/* ---------- Pixel Watch: workouts, steps and the day's total calories ----------
   settings.watch = { on, since (first day synced), at (last sync) }. Each synced day gets
   d.watch = { kcal (total so far, rest included), act (active part, null if not given), steps, to (time covered) }; workouts become acts with src "watch". */
const WS = { busy: false, err: "" };
const watchOn = () => !!S.settings.watch?.on;
// the watch's workout types → the app's activities
const W_TYPE = [[/WALK|HIK/, "marche"], [/SPINNING|STATIONARY|INDOOR/, "velo"], [/E_?BIK|ELECTRIC/, "veloelec"], [/BIK|CYCL/, "velodehors"], [/SWIM/, "natation"], [/DANC|ZUMBA/, "danse"], [/STRENGTH|WEIGHT|CALISTHEN|CIRCUIT|CROSSFIT/, "halteres"], [/PILATES|YOGA/, "pilates"]];
const wActId = t => (W_TYPE.find(([rx]) => rx.test(t)) || [, "autre"])[1];
// same kind of activity, for spotting one noted by hand that the watch also measured
const actFam = a => isRenfo(a) ? "renfo" : /marche/.test(a.actId) ? "marche" : /velo|aquabike|rpm/.test(a.actId) ? "velo" : /natation/.test(a.actId) ? "nage" : a.actId || a.name;
const sameAct = (a, b) => actFam(a) === actFam(b) && Math.abs(a.min - b.min) <= Math.max(10, b.min / 2);
function watchAddWorkout(x) {
  const dd = ensureDay(x.day);
  if (dd.acts.some(a => a.wid === x.wid) || (dd.watchGone || []).includes(x.wid)) return null;
  const ac = ACTS.find(a => a.id === wActId(x.type)), renfo = !!ac.renfo;
  const rec = { id: uid(), src: "watch", wid: x.wid, start: x.start, actId: ac.id, name: x.name || ac.name, detail: x.detail || "", min: x.min, intensity: x.intensity ?? 1, kcal: Math.max(0, x.kcal), kcalMode: "watch", renfo, type: renfo ? "muscle" : "cardio" };
  // the watch wins over the same activity noted by hand
  const dup = dd.acts.find(a => !a.src && sameAct(a, rec));
  if (dup) dd.acts = dd.acts.filter(a => a !== dup);
  dd.acts.push(rec);
  return dup ? `${dup.detail || dup.name} notée à la main remplacée par celle de la montre ⌚` : null;
}
// walks the watch did not record as a workout (detected on its own, not started): found in the steps, 5 minutes at a time.
// A walk = at least 15 minutes at 80 steps a minute or more (one slower window allowed inside), outside any workout.
const WALK_WIN = 400, WALK_GAP = 150, WALK_MIN = 3;
function stepWalks(k, wins, until) {
  const busy = (ensureDay(k).acts || []).filter(a => a.src === "watch" && a.start && !String(a.wid).startsWith("pas-")).map(a => [a.start, a.start + a.min * 60e3]);
  const out = []; let run = null;
  const close = () => {
    if (!run) return; const r = run; run = null;
    while (r.w.length && r.w.at(-1).n < WALK_WIN) r.w.pop();
    const good = r.w.filter(x => x.n >= WALK_WIN).length, st = r.w[0]?.t, en = st + r.w.length * 300e3;
    if (good < WALK_MIN || en > until - 600e3 || busy.some(([a, b]) => st < b && en > a)) return; // still walking, or inside a workout
    const steps = r.w.reduce((a, x) => a + x.n, 0), min = r.w.length * 5, spm = steps / min, i = spm < 95 ? 0 : spm < 115 ? 1 : 2;
    out.push({ wid: "pas-" + st, day: k, start: st, type: "WALKING", name: "Marche", detail: `${Math.round(steps / 100) * 100} pas, détectée par la montre`, intensity: i, min, kcal: actKcal(ACTS.find(a => a.id === "marche").met[i], min) });
  };
  for (const x of wins) {
    const next = run && x.t === run.w.at(-1).t + 300e3;
    if (x.n >= WALK_WIN) { if (!next) { close(); run = { w: [] }; } run.w.push(x); }
    else if (next && x.n >= WALK_GAP && run.w.at(-1).n >= WALK_WIN) run.w.push(x);
    else close();
  }
  close();
  return out;
}
// meals sent to Google Health (settings.watch.send = first day sent): each entry is one food, under its meal.
// d.gh = { entry id: [name given by Google, what was sent] }. An entry can't be changed there: deleted, then sent again.
const GH_MEAL = { pdj: ["BREAKFAST", 8, 0], dej: ["LUNCH", 12, 30], gouter: ["SNACK", 16, 30], diner: ["DINNER", 19, 30] };
let ghErr = "";
async function ghSend() { // true = done, false = failed, null = nothing asked
  const w = S.settings.watch; if (!w?.send) return null;
  ghErr = ""; if (!canSend()) return null;
  try {
    const today = TODAY();
    for (const k of Object.keys(S.days).filter(k => k >= w.send && k <= today).sort()) {
      const d = S.days[k], gh = d.gh || {}, sig = e => JSON.stringify([e.meal, e.name, ...["kcal", "p", "g", "l"].map(m => r1(num(e[m]) * num(e.qty, 1)))]);
      const now = new Map((d.entries || []).map(e => [e.id, e]));
      const old = Object.keys(gh).filter(id => gh[id][0] && (!now.has(id) || gh[id][1] !== sig(now.get(id)))); // no name given = it can't be deleted there: left as is
      if (old.length) { await deleteMeals(old.map(id => gh[id][0])); for (const id of old) delete gh[id]; save(); }
      for (const [id, e] of now) { if (gh[id]) continue; if (!w.send) return null;
        const m = GH_MEAL[e.meal] || ["ANYTIME", 12, 0], at = dateOf(k); at.setHours(m[1], m[2], 0, 0);
        const q = num(e.qty, 1), s = sig(e), name = await sendMeal({ name: e.name, meal: m[0], at: Math.min(at.getTime(), Date.now() - 120e3), kcal: num(e.kcal) * q, p: num(e.p) * q, g: num(e.g) * q, l: num(e.l) * q });
        gh[id] = [name, s]; d.gh = gh; save(); }
    }
    w.sentAt = Date.now(); save(); return true;
  } catch (e) { ghErr = e.code === "expired" ? "" : "Google Health a refusé l'envoi des repas : " + String(e.message || "").slice(0, 160); return e.code === "expired" ? null : false; }
}
// the switch: Google asks for the new right in its own window (only opens from a tap)
function ghToggle(box) {
  const w = S.settings.watch;
  if (!box.checked) { delete w.send; ghErr = ""; save(); return openWatch(); }
  const on = () => { w.send = TODAY(); save(); openWatch(); watchSync(false).then(() => { if ($("#wSend")) openWatch(); }); };
  if (canSend()) return on();
  if (!gisReady()) { box.checked = false; loadGis().catch(() => {}); return toast("Encore une seconde, puis touche à nouveau"); }
  watchConnect(true, true, bodyOn()).then(() => { if (canSend()) return on(); box.checked = false; toast("Google n'a pas donné l'autorisation d'écrire les repas"); })
    .catch(() => { box.checked = false; toast("Autorisation Google annulée"); });
}
// the scale's weigh-ins (eufy → Google Health): they fill the last 7 days, never over a value noted by hand.
// m.gh = what came from there ({ poids, tgc }): a value that differs from it was noted by hand. settings.watch.body = false: not wanted.
const bodyOn = () => S.settings.watch?.body !== false;
async function bodySync() { // the message to show, "" when nothing new
  const w = S.settings.watch, today = TODAY(), got = [];
  const list = await weighIns(addDays(today, -6), addDays(today, 1));
  for (const x of list) {
    if ((w.bodyGone || []).includes(x.day)) continue;
    const id = "m" + x.day.replace(/-/g, ""), m = S.measures[id] || {}, vals = {};
    for (const [k, v] of [["poids", x.kg], ["tgc", x.fat]]) if (v > 0 && (!m[k] || m[k] === m.gh?.[k]) && m[k] !== r1(v)) vals[k] = r1(v);
    if (!Object.keys(vals).length) continue;
    addMeasure(x.day, vals); S.measures[id].gh = { ...m.gh, ...vals }; got.push(vals);
  }
  const last = list.filter(x => x.kg > 0).at(-1); if (last) w.bodyLast = last.day;
  if (!got.length) return "";
  fillSettings();
  const kgs = got.filter(v => v.poids);
  return kgs.length > 1 ? `⚖️ ${kgs.length} pesées reprises de ta balance` : kgs.length ? `⚖️ ${fr(kgs[0].poids)} kg repris de ta balance` : "⚖️ Masse grasse reprise de ta balance";
}
// the switch: the right to read the weight is asked in Google's window (only opens from a tap)
function bodyToggle(box) {
  const w = S.settings.watch;
  if (!box.checked) { w.body = false; save(); return; }
  const on = () => { delete w.body; save(); watchSync(false).then(() => { if ($("#wBody")) openWatch(); }); };
  if (canWeigh()) return on();
  if (!gisReady()) { box.checked = false; loadGis().catch(() => {}); return toast("Encore une seconde, puis touche à nouveau"); }
  watchConnect(true, !!w.send, true).then(() => { if (canWeigh()) return on(); box.checked = false; toast("Google n'a pas donné l'autorisation de lire ton poids"); })
    .catch(() => { box.checked = false; toast("Autorisation Google annulée"); });
}
async function watchSync(silent) {
  if (!watchOn() || WS.busy) return;
  if (!hasToken()) { renderMove(); return; }
  WS.busy = true; WS.err = ""; renderMove();
  try {
    const w = S.settings.watch, today = TODAY(), now = Date.now();
    let from = w.last && w.stepsV ? addDays(w.last, -1) : addDays(today, -6); if (from < w.since) from = w.since; if (from < addDays(today, -6)) from = addDays(today, -6);
    const msgs = [];
    for (const x of await watchExercises(from, addDays(today, 1))) { if (x.day < w.since) continue; const m = watchAddWorkout(x); if (m) msgs.push(m); }
    for (let k = from; k <= today; k = addDays(k, 1)) {
      const st = dateOf(k).getTime(), en = Math.min(now, dateOf(addDays(k, 1)).getTime());
      const t = await watchTotals(st, en);
      if (t.kcal || t.steps || S.days[k]) ensureDay(k).watch = { kcal: t.kcal, act: t.act, steps: t.steps, to: en };
      if (t.steps >= 1500) try { for (const x of stepWalks(k, await watchSteps(st, en), en)) { const m = watchAddWorkout(x); if (m) msgs.push(m); } } catch (e) { if (e.code === "expired") throw e; /* no 5-minute steps: workouts only */ }
    }
    let noBody = false;
    if (bodyOn() && canWeigh()) try { const m = await bodySync(); if (m) msgs.unshift(m); } catch (e) { if (e.code === "expired") throw e; noBody = true; /* the rest of the sync stays good */ }
    w.last = today; w.stepsV = 1; w.at = now; save(); renderAll();
    const sent = await ghSend(); renderMove();
    if (msgs.length) toast(msgs[0]); else if (!silent) toast(noBody ? "Montre synchronisée ⌚, mais poids non repris" : sent === false ? "Montre synchronisée ⌚, mais repas non envoyés" : "Montre synchronisée ⌚");
    return msgs.length;
  } catch (e) {
    WS.err = e.code === "notlinked" ? "Relie ton compte dans l'app Fitbit, puis réessaie." : e.code === "expired" ? "" : "Synchro impossible pour l'instant.";
    if (!silent && WS.err) toast(WS.err);
  } finally { WS.busy = false; renderMove(); }
}
// a tap on ⌚: sign in again if needed (Google's window only opens from a tap), then sync
function watchTap(first) {
  const send = !first && !!S.settings.watch?.send, body = first || bodyOn();
  if (hasToken() && !first && (!send || canSend()) && (!body || canWeigh())) return watchSync(false);
  if (!gisReady()) { loadGis().catch(() => {}); return toast("Encore une seconde, puis touche à nouveau"); }
  watchConnect(!first, send, body).then(() => {
    if (send && !canSend()) ghErr = "Google n'a pas donné l'autorisation d'écrire les repas.";
    if (first) { S.settings.watch = { on: true, since: TODAY() }; save(); }
    if (body && !canWeigh()) { S.settings.watch.body = false; save(); } // refused: not asked again at each sync, the switch in « Ma montre » does it
    watchSync(first).then(n => first && !n && toast("Montre connectée ⌚"));
  }).catch(e => { if (!/closed|popup_closed/.test(e.message)) toast("Connexion à Google annulée"); });
}
function watchOff() { watchRevoke(); S.settings.watch = { ...(S.settings.watch || {}), on: false }; delete S.settings.watch.send; save(); closeModal(); renderAll(); toast("Montre déconnectée"); }
function openWatch() {
  const w = S.settings.watch || {};
  openModal(sheet("Ma montre", `<p>⌚ Pixel Watch reliée depuis le ${esc(fmtDate(w.since))}.${w.at ? ` Dernière synchro : ${new Date(w.at).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}</p>
    <div class="row pf-sport"><label class="switch"><input type="checkbox" id="wSend" ${w.send ? "checked" : ""}><span>Envoyer mes repas à Google Health</span></label>${helpQ("ghsend")}</div>
    <div class="row pf-sport"><label class="switch"><input type="checkbox" id="wBody" ${bodyOn() ? "checked" : ""}><span>Reprendre le poids de ma balance</span></label>${helpQ("ghbody")}</div>
    ${bodyOn() && w.bodyLast ? `<p class="small muted">Dernière pesée reçue : ${esc(fmtDate(w.bodyLast))}</p>` : ""}
    ${w.send && (ghErr || w.sentAt) ? `<p class="small ${ghErr ? "w-err" : "muted"}">${ghErr ? esc(ghErr) : `Repas envoyés ${new Date(w.sentAt).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`}</p>` : ""}
    <div class="actions"><button class="btn primary" data-act="watch-sync">Synchroniser</button><button class="btn ghost danger" data-act="watch-off">Déconnecter</button></div>`));
  $("#wSend").onchange = e => ghToggle(e.target);
  $("#wBody").onchange = e => bodyToggle(e.target);
}
// how many kcal this day differs from your usual day (métabolisme × facteur), from the watch; null = not usable
const W_WAKE = [7, 23]; // daily-life part of the usual day is spread over these hours, the night is at rest
function usualKcal(from, to) {
  const s = S.settings; if (to <= from) return 0;
  const d0 = new Date(from); d0.setHours(W_WAKE[0], 0, 0, 0); const d1 = new Date(from); d1.setHours(W_WAKE[1], 0, 0, 0);
  const awake = Math.max(0, Math.min(to, d1) - Math.max(from, d0));
  return s.bmr * (to - from) / 864e5 + s.bmr * (s.factor - 1) * awake / ((W_WAKE[1] - W_WAKE[0]) * 3600e3);
}
function watchShift(d) {
  const w = d.watch, s = S.settings; if (!watchOn() || !w || !d.date || d.date < s.watch.since) return null;
  if (w.steps < 500) return null; // not worn this day (yet): the usual calculation
  const end = dateOf(addDays(d.date, 1)).getTime();
  const projected = w.kcal + usualKcal(Math.min(w.to, end), end); // the hours to come: like a usual day
  const byHand = (d.acts || []).filter(a => a.src !== "watch" && !a.worn).reduce((a, x) => a + (x.kcal || 0), 0); // moments without the watch
  return r0(projected + byHand - s.bmr * s.factor);
}
// what the watch measured this day: { act, total } in kcal, with the activities noted without it; null = nothing measured
function watchKcal(d) {
  const w = d.watch; if (!watchOn() || !w || !(w.kcal > 0 || w.act > 0)) return null;
  const st = dateOf(d.date).getTime(), rest = S.settings.bmr * Math.max(0, w.to - st) / 864e5;
  const hand = (d.acts || []).filter(a => a.src !== "watch" && !a.worn).reduce((a, x) => a + (x.kcal || 0), 0);
  const act = w.act || Math.max(0, w.kcal - rest);
  return { act: r0(act + hand), total: r0((w.kcal || act + rest) + hand) };
}
// the watch already has this activity (same day, same kind): offer to undo the one noted by hand
function warnWatchDup(dd, rec) {
  const w = dd.acts.find(a => a.src === "watch" && a !== rec && sameAct(a, rec)); if (!w) return false;
  toast(`La montre a déjà compté ${w.name} (${w.min} min) ce jour-là`, ["Annuler", () => { dd.acts = dd.acts.filter(a => a !== rec); saveDay(); renderAll(); }]);
  return true;
}

/* ---------- render: header ---------- */
const DAYS_AHEAD = 7;
const dayName = k => { const t = TODAY(); return k === t ? "Aujourd'hui" : k === addDays(t, -1) ? "Hier" : k === addDays(t, 1) ? "Demain" : dateOf(k).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }); };
// "d'hier", "de demain", "du mar. 3 déc." for the day on screen when it isn't today (the Plats tab has no date bar)
const dayOf = k => k === TODAY() ? "" : k === addDays(TODAY(), -1) ? " d'hier" : k === addDays(TODAY(), 1) ? " de demain" : " du " + dayName(k);
function renderHeader() {
  const t = TODAY();
  $("#dateLabel").textContent = dayName(S.date);
  $("#nextDay").disabled = S.date >= addDays(t, DAYS_AHEAD); // up to a week ahead, to plan the next days
  $(".datenav").hidden = S.tab !== "jour" && S.tab !== "bouger"; // the day only matters on the Assiette and Activités
  $$("nav.tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === S.tab)));
  ["jour", "plats", "bouger", "semaine", "profil"].forEach(t2 => { $("#tab-" + t2).hidden = t2 !== S.tab; });
}

/* ---------- render: summary (Yazio-style: eaten | remaining ring | activity, then 3 macro columns) ---------- */
// Calorie ring: green up to the target, then only the part above it in orange (wrapping from the top again).
function kcalArcs(c, r, w, ratio) {
  const C = 2 * Math.PI * r, arc = (v, col) => `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(1, v))}" transform="rotate(-90 ${c} ${c})"/>`;
  return (ratio > 0 ? arc(ratio, "var(--accent)") : "") + (ratio > 1.005 ? arc(ratio - 1, "var(--warn)") : "");
}
// Macro bar fill: the part above the target in a darker shade of the macro colour (protein may go over freely).
function macFill(v, target, color, canOver = true) {
  if (!target || !(v > 0)) return "";
  if (!canOver || v <= target) return `<i style="width:${Math.min(100, v / target * 100)}%;background:${color}"></i>`;
  const a = target / v * 100;
  return `<i class="mf-a" style="width:${a}%;background:${color}"></i><i class="mf-b" style="width:${100 - a}%;background:color-mix(in srgb, ${color} 55%, #000)"></i>`;
}
let sumBonus = false, sumBonusT = 0;
function renderSum() {
  const d = day(), t = totals(d), tg = targets(d), wa = watchKcal(d);
  const C = 2 * Math.PI * 62, left = tg.kcal - r0(t.kcal);
  const bk = tg.sport && tg.bonus.kcal > 0 ? tg.bonus.kcal : 0, sb = sumBonus && bk > 0, tap = bk ? ` data-act="sum-bonus" tabindex="0"` : "";
  const col = (k, v, target, color, bon = 0, canOver = true) => `<div class="yzm"${tap}><span class="yzm-l">${k}</span><div class="bar mini${bon > 0 ? " bon" : ""}">${bon > 0 ? `<s style="width:${bon / target * 100}%"></s>` : ""}${macFill(v, target, color, canOver)}</div>${sb && bon > 0 ? `<span class="num yzm-v yzm-b">+${bon} g sport</span>` : `<span class="num yzm-v">${r0(v)} / ${target} g</span>`}</div>`;
  $("#sum").innerHTML = `${tg.sport ? helpQ("bonus") : ""}
    <div class="yz">
      <div class="yz-side"><b class="num">${r0(t.kcal)}</b><span>Mangé</span>${wa ? `<b class="num yz-tot">${r0(wa.total)}</b><span class="yz-totl">dépensées</span>` : ""}</div>
      <div class="ring" role="img" aria-label="${r0(t.kcal)} kcal mangées sur ${tg.kcal}"${tap}>
        <svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="62" fill="none" stroke="var(--sunk)" stroke-width="11"/>
        ${bk ? `<circle cx="75" cy="75" r="62" fill="none" stroke="var(--move)" stroke-opacity=".35" stroke-width="11" stroke-dasharray="${C * bk / tg.kcal} ${C}" transform="rotate(${-90 + 360 * (1 - bk / tg.kcal)} 75 75)"/>` : ""}
        ${kcalArcs(75, 62, 11, tg.kcal ? t.kcal / tg.kcal : 0)}</svg>
        ${sb ? `<div class="c"><span class="big num" style="color:var(--move)">+${bk}</span><span class="muted small">kcal grâce<br>au sport</span></div>` : `<div class="c"><span class="big num">${Math.abs(left)}</span><span class="muted small">${left >= 0 ? "restantes" : "en trop"}</span></div>`}
      </div>
      <div class="yz-side"><b class="num">${tg.sport ? (bk ? "+" + bk : 0) : tg.burn}</b><span>${tg.sport ? "Bonus sport" : "Brûlées"}</span>${!tg.sport && tg.burn ? `<span class="yz-off">non comptée</span>` : ""}</div>
    </div>
    <div class="yz-macros">
      ${col("Protéines", t.p, tg.p, "var(--prot)", 0, false)}
      ${col("Glucides", t.g, tg.g, "var(--carb)", tg.bonus.g)}
      ${col("Lipides", t.l, tg.l, "var(--fat)", tg.bonus.l)}
    </div>`;
  renderWater(); renderFv();
}
function renderWater() {
  const card = $("#water"); card.hidden = S.settings.waterShow === false; if (card.hidden) return;
  const n = day().water || 0, goal = S.settings.waterGoal || 8, slots = Math.max(goal, n), ml = S.settings.waterMl || 250;
  const glass = i => `<button class="glass ${i < n ? "on" : ""}" data-act="water-set" data-n="${i === n - 1 ? i : i + 1}" aria-label="${i + 1} verre${i ? "s" : ""}"><svg viewBox="0 0 24 24"><path class="w" d="M6.6 9h10.8l-1.2 12H7.8z"/><path d="M5 3h14l-2 18H7z"/></svg></button>`;
  $("#water").innerHTML = `<div class="card-h"><h2>Eau</h2><span class="muted small num">${n} / ${goal} verres</span></div>
    <div class="glasses">${Array.from({ length: slots }, (_, i) => glass(i)).join("")}${n >= goal ? `<button class="glass more" data-act="water" data-d="1" aria-label="Un verre de plus">+</button>` : ""}</div>`;
}

/* ---------- "?" help bubbles ---------- */
const helpQ = k => `<button class="help-q" data-act="help" data-h="${k}" aria-label="Explication">?</button>`;
const ICO = {
  food: '<path d="M12 7.5c-2-1.5-6.5-1.2-7.3 3-.8 4.2 1.6 10 4.6 10 1.1 0 1.7-.6 2.7-.6s1.6.6 2.7.6c3 0 5.4-5.8 4.6-10-.8-4.2-5.3-4.5-7.3-3z"/><path d="M12 7.5c0-2.2 1-3.7 3-4.5"/>',
  pot: '<path d="M5 10h14v5a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5z"/><path d="M3 10h18M2 13h3M19 13h3M9 6.5c0-1 .8-1.5.8-2.5M14 6.5c0-1 .8-1.5.8-2.5"/>',
  book: '<path d="M3 5.5c3-1.2 6-1 9 1V20c-3-2-6-2.2-9-1z"/><path d="M21 5.5c-3-1.2-6-1-9 1V20c3-2 6-2.2 9-1z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  fridge: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M5 10h14M8.5 5.5v2M8.5 13v3.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 21a2 2 0 0 0 4 0"/>',
};
const ic = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;
const FOLD = {};
let MWEEK_TXT = ""; // where the week stands on "Bouger", shown in its ? bubble
const HELP = {
  label: "Produit introuvable ou sans valeurs : prends en photo son tableau nutritionnel (et son nom si tu veux), Claude le lit et remplit les valeurs. Tu vérifies avant d'ajouter.",
  hkcal: () => `La courbe : tes calories mangées chaque jour où tu as noté un repas (les autres jours sont sautés)${detAgg()}. La bande pâle : la zone visée, jusqu'à 108 % de ton objectif du jour (en dessous, c'est réussi aussi). Point plein : dans la zone ; orange : au-dessus. La tendance compare à la période d'avant : verte si tu t'es rapprochée de ta cible. Touche un jour pour l'ouvrir.`,
  hprot: () => `Tes protéines par jour noté${detAgg()}. La bande commence à 80 % de ton objectif : un point plein l'a atteinte. Touche un jour pour l'ouvrir.`,
  hmac: () => { const s = S.settings, t = targets(day()); return `La part de tes calories qui vient des protéines, des glucides et des lipides, sur les jours notés de la période (1 g de protéines ou de glucides = 4 kcal, 1 g de lipides = 9 kcal).<br><br>« Cible » vient de tes réglages du Profil : <b>protéines</b> = ${fr(s.protPerKg)} g par kg × ${fr(s.weight)} kg = ${t.p} g, soit ${t.p * 4} kcal ; <b>lipides</b> = ${s.fatPct} % de tes calories (${t.l} g) ; <b>glucides</b> = le reste des calories (${t.g} g). Les pourcentages sont calculés sur tes objectifs des jours de la période.`; },
  hmove: () => `Tes minutes d'activité par jour${detAgg()}, et en rose la part de renfo. La bande commence à ton objectif (${S.settings.moveGoal || 30} min par jour). Touche un jour pour l'ouvrir.`,
  hfv: () => `Tes portions de fruits et légumes par jour noté${detAgg()}. La bande commence à ton objectif de ${S.settings.fvGoal || 5} portions.`,
  hwater: () => `Tes verres d'eau par jour où tu en as noté${detAgg()}. La bande commence à ton objectif de ${S.settings.waterGoal || 8} verres (${S.settings.waterMl || 250} ml chacun).`,
  pnai: "Écris ta liste en vrac (« 3 boîtes de pois chiches, du riz, cumin, paprika, 6 œufs… ») et/ou joins des photos de ton frigo ou de ton placard, puis touche « Créer la liste » : Claude reconnaît les produits et range chacun au bon endroit (frigo, placard, épices…). Tu vérifies avant d'ajouter.",
  start: "Ton bilan InBody de départ : il sert de référence pour suivre ton évolution (★ dans l'historique de « Mon évolution »), et son métabolisme de base sert à calculer tes besoins. Ton poids actuel se note dans « Mon évolution ».",
  cible: () => { const c = cible(), tg = targets(day());
    return `Ce que tu vises, d'après ton bilan : par exemple 7,8 kg de gras en moins et 7,9 kg de muscle en plus.${c.mg || c.muscle ? `<br><br>L'objectif n'est pas de maigrir mais de <b>changer la composition</b> : <b>−${esc(fr(num(c.mg)))} kg de gras et +${esc(fr(num(c.muscle)))} kg de muscle</b>. Trois leviers : <b>des protéines tous les jours (${tg.p} g)</b>, <b>du renforcement 3 fois par semaine</b> même court, et un déficit calorique léger seulement.` : ""}`; },
  meal: "Écris (ou dicte avec le micro du clavier) comme tu parlerais : « une grosse assiette de pâtes au pesto avec du parmesan et une pomme ». Tu peux aussi joindre une photo de l'assiette, prise sur le moment ou choisie dans ta galerie : Claude se sert des deux quand tu touches « Estimer ». Un plat cuisiné arrive avec ses ingrédients : touche-le pour en ajouter, changer une quantité ou en retirer, et coche « Enregistrer dans mes plats » pour le retrouver plus tard. Les aliments simples (une pomme, un yaourt) restent à part.",
  sess: "Touche une séance pour voir chaque exercice expliqué. ▶ démarre le minuteur : la consigne s'affiche pendant l'effort, le prochain exercice pendant la pause, et un bip marque chaque changement. <b>✓ Fait</b> note une séance faite sans minuteur, et ＋ la note une fois de plus si tu la refais : ses calories s'ajoutent à ta journée, et ses minutes de renfo comptent pour ta semaine (25 min dans la journée = un jour de renfo).",
  mweek: () => `${MWEEK_TXT ? MWEEK_TXT + "<br><br>" : ""}Chaque barre : tes minutes d'activité de la journée (marche, vélo, renfo, ménage…). La ligne pointillée marque ton objectif de ${S.settings.moveGoal || 30} min par jour ; une barre qui l'atteint passe en bleu foncé. En haut, le total de la semaine sur le repère de 150 min de l'OMS.`,
  pinday: () => `Ce que tu changes ici (quantité, ingrédients) ne vaut que pour ce jour : ton repas épinglé reste le même et revient tel quel le lendemain. « Remplacer » le retire de ce jour et ouvre l'ajout pour mettre autre chose à la place.`,
  movetoday: () => `L'anneau : tes minutes d'activité aujourd'hui sur ton objectif de ${S.settings.moveGoal || 30} min. À côté : ${watchOn() ? "les calories actives (tout ce que tu as dépensé en bougeant, mesuré par la montre) et, en petit, le total depuis minuit, repos compris" : "les calories dépensées"}, le nombre d'activités notées et tes minutes de renfo (${RENFO_MIN} min dans la journée = un jour de renfo)${watchOn() ? ", puis tes pas comptés par la montre" : ""}.${S.settings.sportOn !== false ? watchOn() ? " Avec la montre, ses séances et ta dépense de la journée s'ajoutent à ton objectif sur l'Assiette, sans jamais le faire baisser (voir le ? de la montre)." : ` Une part de ces calories (${S.settings.actShare} %) s'ajoute à ton objectif sur l'Assiette.` : ""} Touche une activité pour la modifier ou la supprimer.`,
  watch: () => watchOn() ? `Tes séances de la Pixel Watch arrivent toutes seules dans ta journée (⌚), avec les calories mesurées par la montre, et tes pas et tes calories s'affichent à côté de l'anneau. Une marche que tu n'as pas lancée sur la montre est retrouvée dans tes pas : au moins 15 minutes à 80 pas par minute ou plus, hors séance. Elle arrive une fois terminée. La synchro se fait à l'ouverture de l'app. Google demande de te reconnecter au bout d'une heure : touche alors « Toucher pour synchroniser ».<br><br>${S.settings.sportOn !== false ? `Tes séances et marches de la montre s'ajoutent à ton objectif comme des activités notées (${S.settings.actShare} % de leurs calories). Si la montre mesure dans la journée plus qu'une journée habituelle (métabolisme × ${fr(S.settings.factor)}) et que c'est plus que tes activités, c'est ce surplus qui compte. Une journée plus calme que d'habitude ne retire rien : la synchro ne fait jamais baisser ton objectif.` : "L'option sport est décochée : ton objectif ne bouge pas avec la montre."}<br><br><b>＋ Enregistrer une activité</b> sert aux moments où tu ne portais pas la montre : elle s'ajoute à ce que la montre a compté. Si tu notes une activité que la montre a aussi mesurée, celle de la montre est gardée. Une séance supprimée ne revient pas. ⚙️ pour déconnecter.`
    : "Relie ta Pixel Watch : tes séances, tes pas et tes calories dépensées arrivent tout seuls dans l'app, et ton objectif suit ta vraie dépense. Il faut te connecter avec ton compte Google (celui de l'app Fitbit).",
  worn: "Coché : ta montre a mesuré cette activité avec le reste de ta journée, ses calories sont déjà comptées. L'activité compte dans tes minutes et ton renfo, mais ses calories ne s'ajoutent pas une deuxième fois.<br><br>Décoche si tu ne portais pas ta montre : ses calories s'ajoutent alors à celles de la montre.",
  watchk: "Les calories actives de la séance, mesurées par ta montre avec ton cœur. Tu peux corriger le chiffre.",
  actk: "Calculé selon ton poids, la durée et l'intensité (valeurs MET de référence). Tu peux corriger le chiffre, ou demander une estimation à Claude.",
  favs: "Coche « ⭐ Favori » en bas de cet écran quand tu enregistres une activité, ou touche ⭐ sur une mini-séance : elle apparaît ici.<br><br>▶ ouvre une séance ; une activité s'ajoute à ta journée en un toucher. ⚙️ permet de retirer un favori ou de changer l'ordre.",
  exlib: "Tous les exercices de l'app, rangés selon le matériel : sans matériel, cardio, assise (discret, au bureau), haltères de 2 kg, élastique jaune (résistance légère), tube de résistance à poignées, mini-bandes à passer autour des cuisses, kettlebells de 6, 8 et 12 kg, sangles de suspension fixées en haut d'une porte. Le matériel choisi dans les filtres des mini-séances filtre aussi cette liste ; sur « Tout », chaque matériel a son groupe à déplier. Touche un exercice pour voir comment le faire, le poids conseillé et les mini-séances qui l'utilisent. <b>✓ Fait</b> le note dans ta journée avec les minutes que tu choisis ; ＋ le note encore une fois.",
  pantry: "Ce que tu as déjà chez toi, rangé par endroit (frigo, placard, épices…). <b>＋ Ajouter</b> : cherche un produit (« Dans mes plats » montre les ingrédients de tes recettes), scanne son code-barres, ou touche <b>Décrire</b> pour écrire tes produits en vrac et/ou photographier ton frigo : Claude fait la liste. Le rangement est deviné. Touche un produit pour le renommer, le ranger ailleurs, noter une <b>date limite</b> (l'Assiette te prévient 2 jours avant) ou le marquer <b>🔸 bientôt fini</b> (il passe dans la liste de courses). Dans le Menu, la <b>liste de courses</b> surligne en vert ce que tu as déjà, et ce que tu coches entre dans ton garde-manger. <b>🍳 Que cuisiner ?</b> (ici ou dans Menu) classe tes plats selon ce que tu as ; dans Mes plats, chaque plat indique s'il te manque des ingrédients, et le tri « Faisables » les range.",
  base: "Les aliments simples qu'on retrouve en ajoutant un repas, rangés par catégorie. <b>＋ Ajouter</b> ouvre la même fenêtre que pour un repas : cherche un produit (Open Food Facts), scanne son code-barres, ou touche <b>Décrire</b> pour l’écrire, le prendre en photo ou photographier son étiquette ; le + le range ici avec sa portion habituelle. Tu peux aussi le saisir à la main. Touche un aliment pour corriger ses valeurs, sa portion ou la taille de son paquet, ou pour le masquer.",
  dishes: "Tes recettes : des assemblages d'aliments de base. Touche un plat pour le modifier, ou ＋ pour l'ajouter à un repas. Pour une variation, <b>Dupliquer</b> (en bas d'un plat) ou un appui long sur un plat de la liste, puis <b>Dupliquer</b>, en ouvre une copie à modifier, photo comprise. Le même appui long permet de <b>Supprimer</b> un plat ; les jours où tu l'as noté ne changent pas. Tes plats sont rangés par catégories : touche une tuile pour l'ouvrir. Un plat peut être dans plusieurs catégories : coche-les dans le plat, ou ＋ dans la catégorie. « Protéiné » se remplit seul avec les plats à 20 g de protéines ou plus par part. ⚙️ change le nom et l'emoji d'une catégorie, « Nouvelle catégorie » en crée une. Dans une catégorie, le tri ↕ range la liste. <b>Importer</b> ajoute une recette depuis un lien ou un fichier.",
  fvset: "Repère officiel français : au moins 5 portions de 80 à 100 g par jour. Les portions sont comptées toutes seules à partir de tes repas ; pour tes plats maison, elles viennent des ingrédients.",
  needs: () => { const s = S.settings, tg = targets(day());
    return `Calories = métabolisme de base (${r0(s.bmr)} kcal${s.inbody?.bmr ? ", de ton bilan" : ", calculé avec ton sexe, ton âge, ta taille et ton poids"}) × ${fr(s.factor)} pour ton quotidien − ${r0(s.deficit)} kcal pour ton objectif = <b>${tg.base} kcal</b>${s.sportOn !== false ? tg.shift != null ? `, plus ${s.actShare} % de tes calories en plus (${tg.burn} kcal) : tes activités, ou ce que la montre a mesuré au-dessus d'une journée habituelle si c'est plus` : `, plus ${s.actShare} % des calories de ton sport du jour` : ""}.<br><br>Protéines = ${fr(s.protPerKg)} g × ${fr(s.weight)} kg (ton dernier poids) = <b>${tg.p} g</b>. Lipides : ${s.fatPct} % des calories ; les glucides complètent. Protéines, lipides et sport se changent dans « Réglages fins ».`; },
  bonus: () => { const d = day(), s = S.settings, tg = targets(d), wa = watchKcal(d), us = r0(s.bmr * s.factor), sh = tg.shift ?? 0, live = d.date === TODAY();
    const why = tg.shift == null ? `les calories de tes activités du jour`
      : sh > tg.act ? `ce que tu dépenses de plus qu'une journée habituelle, d'après la montre (${us + sh} kcal ${live ? "prévues d'ici minuit" : "sur la journée"} − ${us} kcal)`
      : `les calories de tes activités du jour (la montre ne mesure pas plus que ça au-dessus d'une journée habituelle)`;
    return `Ce que tu peux manger en plus grâce à ton sport. C'est déjà compté dans l'anneau : ${tg.base} + ${tg.bonus.kcal} = <b>${tg.kcal} kcal</b> d'objectif.${tg.burn ? `<br><br>Le calcul : ${s.actShare} % de <b>${tg.burn} kcal</b>, ${why}.` : ""}${wa ? `<br><br>En gris, sous « Mangé » : tout ce que tu as dépensé ${live ? "de minuit à la dernière synchro" : "ce jour-là"}, repos compris (${wa.total} kcal).` : ""}`; },
  sport: () => S.settings.sportOn !== false ? `Coché : ${watchOn() ? `${S.settings.actShare} % de tes calories en plus s'ajoutent à ton objectif : c'est le « Bonus sport » de l'Assiette. Les calories en plus : tes activités (séances et marches de la montre comprises), ou ce que la montre a mesuré au-dessus d'une journée habituelle si c'est plus. La synchro ne fait jamais baisser ton objectif` : `les calories dépensées en activité (${S.settings.actShare} % d'entre elles) s'ajoutent à ton objectif`}, et les glucides et lipides permis bougent avec. Les protéines restent fixes.`
    : "Décoché : ton objectif reste le même que tu bouges ou non. Le sport creuse ton déficit au lieu de t'autoriser à manger plus.",
  key: "Sert à « Décrire » (repas, aliments, garde-manger), à la lecture d'étiquettes, aux recettes importées, aux astuces et aux idées de repas. Crée une clé sur openrouter.ai (menu Keys, après avoir ajouté quelques dollars de crédit) et colle-la ici. Elle commence par sk-or-. Elle reste sur ce téléphone et n'est jamais incluse dans les sauvegardes.",
  expall: () => { const c = backupCounts(); return `<p><b>Tout exporter</b> crée un fichier <b>coach-recompo-tout-…json</b> avec :</p>
    <ul><li><b>l'historique</b> : ${c.days} jour${c.days > 1 ? "s" : ""} noté${c.days > 1 ? "s" : ""} (repas, quantités, activités, eau, fruits et légumes ajoutés à la main) ;</li>
    <li><b>tes plats</b> : ${c.dishes}, avec ingrédients, photos et astuces ;</li>
    <li><b>les aliments de base</b> que tu as ajoutés ou modifiés (${c.base}), et ceux que tu as masqués ;</li>
    <li><b>tes bilans corporels</b> (${c.measures}) ;</li>
    <li><b>ton profil et tes réglages</b> : poids, métabolisme, objectifs, option sport, fruits et légumes, eau, thème, préférences pour Claude, tes idées protéinées et celles retirées.</li></ul>
    <p>La <b>clé Claude n'est jamais incluse</b>. C'est le fichier à garder pour changer de téléphone.</p>`; },
  expdish: () => { const c = backupCounts(); return `<p><b>Exporter mes plats</b> crée un fichier <b>coach-recompo-plats-…json</b> avec seulement tes ${c.dishes} plats (ingrédients, parts, types, photos, liens, astuces) et les aliments de base que tu as ajoutés ou modifiés (ils servent d'ingrédients).</p>
    <p>Ni historique, ni profil, ni bilans. Pratique pour partager tes recettes ou les copier sur un autre téléphone sans écraser ses données.</p>`; },
  mealshare: `<p><b>Partager</b> envoie ton repas en texte (aliments, quantités, calories et protéines), lisible partout, puis un lien « Ouvrir dans Nabooru ».</p>
    <p>La personne qui ouvre ce lien sur son téléphone a le repas prêt à coller : un appui long sur un de ses repas, puis <b>Coller</b>.</p>
    <p>Si le message dépasse 2 000 caractères (la limite de Discord), le lien ne garde pas les ingrédients des plats, ou il est retiré. Le texte reste complet.</p>`,
  dishshare: `<p><b>Partager</b> envoie la recette en texte (ingrédients, quantités, calories par part, lien de la recette d'origine), lisible partout, puis un lien « Ouvrir dans Nabooru ».</p>
    <p>La personne qui ouvre ce lien sur son téléphone voit le plat dans Nabooru, peut le vérifier puis l'enregistrer dans ses plats.</p>
    <p>Pour une très longue recette, le lien Nabooru est retiré : Discord refuse les messages de plus de 2 000 caractères. Le texte suffit alors pour la refaire.</p>
    <p>Les photos prises avec ton téléphone ne sont pas dans le lien.</p>`,
  expmd: `<p>Crée un fichier <b>recettes-recompo-….md</b> au format du modèle d'import : chaque plat avec ses infos, ses astuces et son tableau d'ingrédients (valeurs pour 100 g).</p>
    <p>Tu peux l'ouvrir sur ton ordinateur, le relire, le donner à Claude pour corriger ou ajouter des recettes, puis le réimporter (Mes plats → Importer → 📂 Un fichier). Les photos prises avec le téléphone n'y sont pas, seuls leurs liens web le sont.</p>`,
  restore: `<p>Choisis un fichier exporté par l'app :</p>
    <ul><li><b>Tout</b> : ajoute les jours, plats, aliments et bilans du fichier. Un jour ou un plat déjà présent est remplacé par celui du fichier ; le reste est gardé. Les réglages sont repris du fichier, ta clé Claude est gardée.</li>
    <li><b>Plats</b> : ajoute ou remplace seulement les plats et aliments de base. Ton historique et ton profil ne bougent pas.</li>
    <li><b>Fichier de recettes (.md)</b> : ouvre l'import de recettes, avec un aperçu avant d'importer.</li></ul>`,
  backup: "Tes données restent sur ce téléphone. Fais une sauvegarde de temps en temps : elle te permet de tout récupérer si tu changes de téléphone ou vides Chrome.",
  ideas: `Des idées choisies selon les protéines qu'il te manque et les calories qu'il te reste, pour le repas choisi. Quand ton petit-déj, ton déjeuner et ton dîner sont notés, seuls de petits compléments (laitage, graines, whey neutre ou protéine de pois glissée dans une soupe, une compote, un lait…) sont proposés, pas un repas de plus ; ils s'ajoutent au repas du moment (le dîner le soir). Elles changent chaque jour, et 🔄 en propose d'autres.<br><br><b>✨ Idées de Claude</b> : Claude regarde ce qu'il te reste à manger aujourd'hui (calories et protéines) et propose 3 idées adaptées à tes goûts et à tes plats.<br><br>Toucher une idée l'ajoute à ce repas. <b>✕</b> la retire pour de bon (« Tout réafficher » les fait revenir). <b>＋ Mon idée</b> crée les tiennes.`,
  renfo: `Pour gagner du muscle, il faut <b>3 jours de renforcement par semaine</b>. Un jour se coche dès que tu cumules <b>25 minutes de renfo</b> : mini-séances « renfo » (bouton <b>✓ Fait</b> ou minuteur), renforcement, pilates, cours renfo de l'Aquatonic (AquaWork, AquaDynamic, AquaTonus, AquaPilates, BodyPump…). Les mini-séances du jour s'additionnent ; un chiffre sous le jour montre où tu en es. La marche et le vélo comptent dans tes minutes mais pas ici.`,
  ghsend: `Chaque aliment noté part vers Google Health à la synchro de la montre, rangé dans son repas, avec ses calories, protéines, glucides et lipides. L'envoi commence au jour où tu l'actives. Si tu modifies ou supprimes un aliment, il est corrigé à la synchro suivante. La première fois, Google demande l'autorisation d'écrire tes repas. Décocher arrête l'envoi : ce qui est déjà parti reste dans Google Health.`,
  ghbody: `À chaque synchro, Nabooru reprend le <b>poids</b> et la <b>masse grasse</b> que ta balance eufy a transmis à Google Health, sur les 7 derniers jours. Une valeur notée à la main n'est jamais remplacée. Plusieurs pesées dans la journée : la première compte. Google Health ne transmet pas le muscle : note-le une fois dans « Autres mesures » (<b>Muscle eufy</b>), Nabooru le calcule ensuite à chaque pesée.<br><br><b>Une pesée manque ?</b> « Dernière pesée reçue » montre où en est Google Health. Si elle est visible dans eufy mais pas ici, c'est qu'elle n'est pas encore arrivée chez Google : ouvre l'app eufy, vérifie que son lien avec Google Health (ou Santé Connect) est actif, puis synchronise à nouveau.`,
  micro: `<p><b>Période</b> : toujours les <b>7 derniers jours terminés</b> (hier et les 6 jours d'avant), quelle que soit la semaine affichée. Moyenne par jour noté : un jour sans rien de noté ne baisse pas la moyenne.</p>
    <p><b>Aujourd'hui</b> : ce que tu as déjà mangé s'ajoute en <b>partie plus claire</b> au bout de la barre (« 38 → 45 % »), sans faire baisser les autres. Les aliments notés aujourd'hui ne sont plus proposés dans « À ajouter ».</p>
    <p>Le pourcentage compare à l'apport recommandé par l'ANSES pour une femme adulte : fer 11 mg, calcium 950 mg, magnésium 300 mg, zinc 9,3 mg, vitamine B12 4 µg, vitamine D 15 µg, oméga-3 2,5 g, fibres 30 g, vitamine C 110 mg, folates 330 µg, iode 150 µg, potassium 3 500 mg. Le sel est un maximum (6 g).</p>
    <p><b>Polyphénols</b> : les antioxydants des plantes (huile d'olive vierge, fruits rouges, thé, café, cacao, noix, épices, oignon…). Il n'y a pas d'apport officiel : le repère de 1 000 mg par jour est celui d'une alimentation riche en végétaux. Valeurs de la base Phenol-Explorer.</p>
    <p><b>Diversité végétale</b> : le nombre de plantes différentes sur les 7 jours (légumes, fruits, céréales, légumineuses, noix, graines, huile d'olive, cacao, café, thé…), chaque plante une seule fois. Herbes et épices comptent ¼. Viser 30 par semaine nourrit un microbiote plus varié. Touche la ligne pour voir la liste.</p>
    <p><b>Aliments fermentés</b> : les jours avec au moins un aliment fermenté encore vivant (yaourt, kéfir, skyr, fromage blanc, légumes lacto-fermentés, choucroute crue, kimchi, miso, kombucha). L'idéal : un peu chaque jour.</p>
    <p><b>À ajouter</b> : en haut, des aliments pour remonter les nutriments sous 70 % : les bonnes sources pour une portion normale (des aliments simples, pas des recettes), sans ceux qui n'en apportent qu'en grande quantité. À richesse proche, ceux que tu manges déjà passent devant. Chaque aliment liste les manques qu'il aide à combler, ceux qui en comblent le plus en premier. Touche pour voir le détail du nutriment.</p>
    <p><b>Pour en avoir plus</b> : quand tu touches un nutriment (sauf le sel), les aliments qui en contiennent le plus, du plus au moins concentré (pour 100 g, tel qu'on le mange). En dessous, ce qu'apporte une portion courante : « 30 g = 55 % du jour ». Une épice peut être en tête et apporter peu, un plat de lentilles l'inverse. Végétarien, plus thon, truite et maquereau. Valeurs moyennes (USDA, Phenol-Explorer) : elles varient selon le produit, surtout l'iode.</p>
    <p><b>À ne pas dépasser</b> : 1 à 2 noix du Brésil par jour (très riches en sélénium). Les algues peuvent apporter beaucoup trop d'iode : petites quantités, pas tous les jours, et avis médical en cas de problème de thyroïde ou de grossesse. Évite le kombu, le plus chargé.</p>
    <p><b>Petites icônes</b> à côté des aliments : 🫒 riche en polyphénols, 🌱 graines germées, 🫙 fermenté. Un plat les prend de ses ingrédients.</p>
    <p>Les valeurs viennent d'une table de référence (proche de la table Ciqual) reconnue par le nom de l'aliment, ou d'Open Food Facts pour un produit scanné. Les aliments non reconnus ne comptent pas : la dernière ligne dit quelle part de ce que tu as mangé est calculée. Touche un nutriment pour voir tes 15 principales sources. La vitamine D vient surtout du soleil : un chiffre bas en hiver est courant, parles-en à ton médecin.</p>`,  hist: "Le score de la période = objectifs atteints (calories, protéines à 80 %, activité, fruits et légumes) sur les jours terminés ; aujourd'hui n'ajoute que les objectifs déjà atteints, jamais de pénalité. Chaque jour a trois anneaux : calories (extérieur), protéines, mouvement (intérieur). Un anneau plein = objectif atteint ; la partie orange = calories au-dessus de l'objectif. Touche un jour pour voir le détail. La comparaison avec la période d'avant porte sur le même nombre de jours terminés. Les jours à venir que tu as déjà remplis s'affichent en clair ; « Prévu » donne le score si tu suis ce que tu as prévu.",
  lbprof: "Les profils enregistrés dans ta balance, avec leur année de naissance. « Nabooru » est celui que Nabooru utilise pour tes pesées (nom NAB). « sur 8 » : le nombre de profils que la balance accepte au maximum.<br><br>✕ supprime un profil de la balance, avec les pesées qu'elle gardait pour lui. Tes mesures dans Nabooru ne changent pas. Si tu supprimes celui de Nabooru, il est recréé à la prochaine pesée.",
  mue: `<b>Muscle eufy</b> : recopie la « Masse musculaire » en kg affichée par l'app eufy (pas la « masse musculaire squelettique », ni le %), pour un jour où ton poids et ta masse grasse sont notés. Nabooru en déduit le poids de tes os (poids − gras − muscle), puis calcule ton muscle pour toutes tes autres pesées. Dans l'historique, <b>≈</b> signale une valeur calculée : elle peut différer un peu de celle d'eufy. Si l'écart grandit, note à nouveau ton muscle : le calcul se recale à partir de ce jour.<br><br><b>Muscle MMS</b> : la masse musculaire squelettique de ton bilan InBody. Elle ne compte que les muscles qui font bouger le corps, elle est donc bien plus basse : les deux ne se comparent pas.`,
  meas: "Ton poids se note en un geste sur la ligne ⚖️. <b>Balance eufy</b> : si ta montre est reliée, la synchro ⌚ reprend tout seul le poids et la masse grasse transmis à Google Health, pour les jours où tu n'as rien noté. <b>Bouton Bluetooth</b> (Chrome sur Android) : pèse-toi avec ta balance Runtastic Libra. Tapote la balance pour l'allumer, touche le bouton et choisis-la vite dans la liste (elle s'éteint au bout de quelques secondes), puis monte dessus pieds nus. Si ça coupe : ferme l'appli Runtastic Libra et openScale (elles peuvent prendre la balance avant Nabooru), puis touche Réessayer : poids, gras, eau, muscle (%) et os sont notés tout seuls pour aujourd'hui. La première fois, Nabooru crée son profil « NAB » dans la balance avec ton sexe, ton âge et ta taille. <b>＋ Autres mesures</b> : masse grasse, muscle, et mensurations (tours de poitrine, de taille et de hanches), à noter toutes les 4 à 6 semaines (balance impédancemètre, mètre ruban bien à plat, sans serrer : poitrine au plus fort, taille au plus fin, hanches au plus large) ; choisir une date déjà mesurée permet de la corriger. Les boutons sous la ligne (Poids, Tours, Gras, Muscle…) changent la courbe : ils apparaissent dès qu'une mesure existe. <b>Tours</b> montre tes mensurations ensemble : chaque courbe part de 0 à sa première mesure et indique les cm pris ou perdus depuis. « Muscle eufy » est calculé à partir de ton poids et de ton gras (note-le une fois dans Autres mesures), « Muscle MMS » vient de ton bilan InBody (kg), « Muscle % » de la balance Libra. <b>Historique</b> liste toutes tes mesures (★ = ton bilan de départ).",
  prof: "<b>Moi</b> : sexe, âge, taille. <b>Bilan de départ</b> : ton bilan InBody, ton point de départ. <b>Objectifs</b> : ce que tu vises et ton activité au quotidien ; tes besoins se recalculent dès que tu changes un choix. Ton poids se note dans « Mon évolution » : il sert aussi au calcul.",
  inbody: "Recopie ton dernier bilan InBody. Le poids et le métabolisme de base servent à calculer tes besoins.",
  imprec: `<p>1. Sur ton ordinateur, télécharge le <b>modèle</b> et donne-le à Claude (claude.ai) avec des liens de recettes : « ajoute ces recettes à ce fichier en suivant la consigne ».</p>
    <p>2. Tu peux relire et corriger le fichier dans n'importe quel éditeur de texte : chaque recette a ses infos, ses astuces et un tableau d'ingrédients (valeurs pour 100 g).</p>
    <p>3. Envoie-toi le fichier (Drive, mail…), puis choisis-le ici. L'app le lit elle-même : <b>aucun token</b> utilisé.</p>
    <p>Une recette qui porte le même nom qu'un de tes plats le remplace, si tu la coches.</p>`,
  shop: "Les ingrédients des plats prévus au menu de la semaine (parts pas encore mangées), rangés par rayon. Les petites quantités (épices, une cuillère d'huile) n'ont pas de chiffre. Surligné en vert : tu en as peut-être déjà dans ton garde-manger, à vérifier. Ce que tu coches entre dans ton garde-manger. En haut : les produits marqués « bientôt fini » et ceux que tu ajoutes à la main.",
  menu: "La liste des plats que tu prévois de manger dans la semaine, sans jour ni repas. <b>＋ Ajouter des plats</b> : cherche ou choisis une catégorie, règle le nombre de parts, touche les plats (le panneau reste ouvert). − / ＋ changent les parts. Pendant la semaine, les plats prévus apparaissent sur l'Assiette, aux repas qui leur vont : un toucher ajoute une part. 🛒 Courses additionne les ingrédients des parts qui restent, rangés par rayon ; coche au fur et à mesure, copie ou partage la liste.",
  rem: "<b>Repas</b> : à l'heure choisie, si le repas n'est pas encore noté, sa ligne sur l'Assiette se colore. Rien si tu l'as noté ou si tu touches « Pas pris ».<br><br><b>Renfo</b> : lundi, mercredi et vendredi, si tu n'as pas encore fait d'activité renfo ce jour-là.<br><br><b>Pesée</b> : le lundi, si tu n'as pas encore noté ton poids du jour.<br><br>L'interrupteur coupe le rappel. Ces rappels s'affichent quand l'app est ouverte : une page web ne peut pas sonner toute seule.",
  remcal: "Crée un événement qui se répète dans Google Agenda, à l'heure choisie ici : ton téléphone sonne même app fermée. Attention, Agenda sonne à chaque fois, même si tu as déjà noté ton repas ou fait ta séance. Pour l'arrêter, supprime l'événement dans Agenda.",
  water: "Compte tes verres d'un toucher sur l'Assiette. Règle combien tu en vises par jour et la taille de ton verre habituel ; les raccourcis (petit verre, verre…) règlent sa contenance d'un toucher.",
  rec: "Ouvre un site, choisis une recette, puis <b>Partager → Nabooru</b> (ou copie son lien ici). L'app lit la page, Claude prépare le plat avec ses ingrédients : tu vérifies, puis tu enregistres.<br><br>Nabooru n'apparaît pas dans Partager ? Il faut l'app <b>installée</b> depuis Chrome (menu ⋮ → <b>Installer l'application</b>, pas « Ajouter un raccourci »). Si elle était déjà installée, désinstalle-la puis réinstalle-la : Android ne découvre le partage qu'à l'installation. Tes données restent dans Chrome, mais fais une sauvegarde avant, par sécurité.",
  ddai: "Écris la recette en vrac (ingrédients, quantités, nombre de parts) ou joins une photo : une recette, une page de livre ou l'assiette. Claude fait la liste des ingrédients quand tu touches « Créer la liste ». Vérifie les quantités, puis enregistre.",
  ddai2: "Écris ce qui change (« j'ajoute 100 g de feta », « 3 œufs au lieu de 4 ») ou joins une photo : Claude ajuste la liste des ingrédients quand tu touches « Appliquer ».",
  baseai: "Écris l'aliment et la portion (« 1 pot de skyr Siggi's 140 g », « 100 g de pois chiches cuits ») et/ou prends-le en <b>photo</b> : Claude donne les valeurs. <b>Étiquette</b> : photographie le tableau nutritionnel d'un paquet, Claude recopie ses valeurs (plus juste qu'une estimation).",
  partg: "Le poids d'une part, en grammes. Laisse vide pour le calcul auto (total des ingrédients ÷ parts, en gris). Il sert pour le poids affiché à côté de la part et quand tu notes le plat en grammes.",
  pnuse: "Ce que tu viens de noter contient des produits de ton garde-manger. Touche un produit pour le garder ou non (les épices sont décochées d'office), puis <b>Retirer</b> : chacun perd une unité (×2 → ×1). Le dernier disparaît du garde-manger et va dans la liste de courses.",
  imp: "Claude garde tous les aliments de ton repas et propose 1 à 3 petites astuces, d'abord des versions plus complètes ou plus protéinées des mêmes aliments (brioche complète, pain complet, chocolat chaud au lait plutôt qu'à l'eau…), et au plus un petit complément à ajouter. En même temps, l'app cherche dans <b>Open Food Facts</b> le même produit d'une autre marque, nettement plus protéiné pour autant de calories (🏷️ Marque, pour les aliments notés en grammes). Deux astuces sur le même aliment ne peuvent pas être cochées ensemble. Décoche celles que tu ne veux pas : le bilan avant → après suit ton choix. <b>Appliquer</b> modifie ton repas avec les astuces cochées.",
  fv: `<p><b>1 portion = 80 à 100 g</b>, soit à peu près la taille d'un poing : une pomme, 2 clémentines, une poignée de fruits rouges, un bol de soupe (½ à 2 portions selon la taille), une assiette de crudités, une demi-assiette de légumes cuits. Les légumes cuisinés en sauce scannés (ratatouille, courgettes à la provençale…) : une demi-boîte = 1 portion.</p>
    <p><b>Ça compte</b> : frais, surgelés ou en conserve, crus ou cuits, en soupe, en compote sans sucre ajouté. Les <b>graines</b> (courge, chia, lin, tournesol, sésame) aussi : une poignée de 30 g = 1 portion, une cuillère à soupe = ½. Les <b>fruits à coque</b> (amandes, noix, noisettes, pistaches, cajou) : une poignée de 20 g = 1 portion. Un verre de jus 100 % pur jus compte pour une seule portion par jour au maximum.</p>
    <p><b>Ça ne compte pas</b> : les pommes de terre (ce sont des féculents) et les légumes secs comme les lentilles ou les pois chiches (excellents pour les protéines, mais comptés à part).</p>
    <p>Chaque aliment est arrondi à la <b>demi-portion au-dessus</b> (0,2 → ½ ; 0,8 → 1).</p>
    <p>Touche les fruits pour voir ce qui a été compté aujourd'hui. Un fruit ou légume pas noté dans un repas : le bouton ＋. Pour en retirer un, touche les fruits puis − sur la ligne « Ajouté à la main ». « Idées de saison » propose des fruits et légumes du mois : touche-en un pour l'ajouter à un repas. Repère du PNNS (mangerbouger.fr).</p>`,
};
let helpBtn = null;
function closeHelp() { $("#helpPop")?.remove(); helpBtn = null; }
function showHelp(btn) {
  if (helpBtn === btn) return closeHelp();
  closeHelp();
  const h = btn.dataset.ht ? `<div class="ht-list">${btn.dataset.ht.split("|").map(x => `<div>${esc(x)}</div>`).join("")}</div>` : HELP[btn.dataset.h]; if (!h) return;
  const pop = document.createElement("div");
  pop.id = "helpPop"; pop.className = "helppop"; pop.setAttribute("role", "dialog");
  pop.innerHTML = typeof h === "function" ? h() : h;
  pop.onclick = closeHelp;
  document.body.appendChild(pop); helpBtn = btn;
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  const top = r.bottom + 8 + hh < innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - 8 - hh);
  pop.style.left = left + "px"; pop.style.top = top + "px";
}
document.addEventListener("pointerdown", e => { if (helpBtn && !e.target.closest("#helpPop") && e.target.closest("[data-act=help]") !== helpBtn) closeHelp(); }, true);
addEventListener("scroll", e => { if (helpBtn && !(e.target instanceof Element && e.target.closest("#helpPop"))) closeHelp(); }, true); // scrolling a long bubble keeps it open
addEventListener("keydown", e => { if (e.key === "Escape") closeHelp(); });

const FV_ICONS = ["🍎", "🥕", "🥦", "🍓", "🍅", "🍐", "🥒", "🍊", "🫐", "🥬"];
let fvHelp = false, fvDetail = false, fvIdeas = false;
function renderFv() {
  const card = $("#fv"); card.hidden = S.settings.fvShow === false; if (card.hidden) return;
  const d = day(), n = totals(d).fv, goal = S.settings.fvGoal || 5, slots = Math.max(goal, Math.ceil(n));
  const fromMeals = r1(n - (d.fvAdj || 0));
  const counted = d.entries.filter(e => fvCount(e) > 0);
  const shown = Math.min(n, goal), adj = r1(d.fvAdj || 0);
  card.innerHTML = `<div class="card-h"><h2>Fruits et légumes${helpQ("fv")}</h2><span class="muted small num">${fr(r1(shown))} / ${goal}${n >= goal ? " ✓" : ""} <button class="fv-chev" data-act="fv-detail" aria-label="Voir ce qui a été compté">${fvDetail ? "▴" : "▾"}</button></span></div>
    <div class="fvline"><button class="fvrow" data-act="fv-detail" aria-expanded="${fvDetail}" aria-label="Voir ce qui a été compté">${Array.from({ length: goal }, (_, i) => { const f = Math.max(0, Math.min(1, n - i)); return `<span class="fvs ${f >= 1 ? "on" : f > 0 ? "half" : ""}" aria-hidden="true">${FV_ICONS[i % FV_ICONS.length]}</span>`; }).join("")}</button>
      <button class="frow-add fv-plus" data-act="fv" data-d="1" aria-label="Ajouter une portion de fruits ou légumes">${PLUS_SVG}</button></div>
    ${fvDetail ? `<div class="fvlist">${counted.length || adj ? counted.map(e => `<div class="fvl"><span>${esc(e.name)} <span class="muted small">· ${esc(mealLabel(e.meal).toLowerCase())}</span></span><b class="num">${fr(fvCount(e))}</b></div>`).join("")
        + (adj ? `<div class="fvl"><span>Ajouté à la main</span><span class="fvl-r"><b class="num">${adj > 0 ? "+" : ""}${fr(adj)}</b>${adj > 0 ? `<button class="fv-minus" data-act="fv-minus" aria-label="Retirer une portion ajoutée à la main">−</button>` : ""}</span></div>` : "")
      : `<p class="muted small">Rien de compté pour l'instant aujourd'hui.</p>`}</div>` : ""}
    <button class="chip sm fv-ideas" data-act="fv-ideas" aria-expanded="${fvIdeas}">🌱 Idées de saison <span aria-hidden="true">${fvIdeas ? "▴" : "▾"}</span></button>
    ${fvIdeas ? `<div class="fv-sea">
        <div class="chips">${seasonNow().map(x => `<button class="chip sm" data-act="season" data-n="${esc(x.n)}">${x.i} ${esc(x.n)}</button>`).join("")}<button class="linkbtn small" data-act="season-all">Tout le mois ›</button></div></div>` : ""}`;
}

/* ---------- render: protein ideas (bottom of the page) ---------- */
// Ideas fitted to what is missing today: protein gap, calories left, chosen moment. Rotates daily; 🔄 reshuffles.
const IDEA_MOM = { pdj: "m", dej: "r", diner: "r", gouter: "g" };
const IDEA_CAP = { m: 30, r: 40, g: 22 };
const IDX = { meal: null, spin: 0, form: false, msg: "" };
const ideaAll = () => [...(S.settings.ideasMine || []).map(x => ({ ...x, mine: true })), ...IDEAS];
function seeded(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
// breakfast, lunch and dinner noted (or skipped): only small add-ons, not another meal
const mealsDone = d => ["pdj", "dej", "diner"].every(m => d.entries.some(e => e.meal === m) || d.skip?.[m]);
function pickIdeas(meal, gap, kLeft, extras) {
  const mom = IDEA_MOM[meal], hide = new Set(S.settings.ideasHide || []), eaten = new Set(day().entries.map(e => e.name.toLowerCase()));
  const target = Math.max(6, Math.min(gap, extras ? 20 : IDEA_CAP[mom])), room = Math.max(kLeft, 150) + 80;
  const c = ideaAll().filter(x => !hide.has(x.id) && (extras ? x.c || (x.mine && x.kcal <= 220) : (x.m || "mrg").includes(mom)) && !eaten.has(x.n.toLowerCase()))
    .map(x => ({ x, s: Math.abs(Math.min(x.p, gap + 5) - target) / target + (x.kcal > room ? 0.8 : 0) + (x.mine ? -0.15 : 0) }))
    .sort((a, b) => a.s - b.s);
  // a pool of the best fits, then a daily shuffle so it stays varied
  const pool = c.slice(0, Math.max(10, c.filter(y => y.s < 0.45).length)), rnd = seeded(`${S.date}|${extras ? "extra" : meal}|${IDX.spin}`);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // your own ideas first (up to 2), when they fit
  const mineP = pool.filter(y => y.x.mine).slice(0, 2), rest = pool.filter(y => !mineP.includes(y));
  return [...mineP, ...rest].slice(0, 4).map(y => y.x).sort((a, b) => b.p - a.p);
}
function renderIdeas() {
  const d = day(), t = totals(d), tg = targets(d), gap = r0(tg.p - t.p), card = $("#ideas");
  const extras = mealsDone(d), meal = IDX.meal || defaultMeal(), kLeft = r0(tg.kcal - t.kcal), hidden = (S.settings.ideasHide || []).length, mine = (S.settings.ideasMine || []).length;
  const head = `<div class="card-h"><h2>Idées${helpQ("ideas")}</h2>${gap > 5 ? `<span class="small num" style="color:var(--prot);font-weight:700">il manque ${gap} g de protéines</span>` : ""}</div>`;
  const moments = `<div class="chips idea-m" role="group" aria-label="Pour quel repas">${MEALS.map(([k, l]) => `<button class="chip sm" data-act="idea-meal" data-m="${k}" aria-pressed="${k === meal}">${esc(l)}</button>`).join("")}</div>`;
  const list = gap > 5 ? pickIdeas(meal, gap, kLeft, extras) : [];
  card.innerHTML = head + (gap > 5 ? (extras ? "" : moments) + `<div class="ideas">${list.map(x => `<div class="idea">
      <button class="idea-add" data-act="idea" data-id="${esc(x.id)}" data-meal="${meal}" aria-label="Ajouter ${esc(x.n)} au ${esc(mealLabel(meal).toLowerCase())}"><span><b>${esc(x.n)}</b>${x.mine ? ` <span class="idea-mine">à moi</span>` : ""}</span><span class="muted small">${esc(x.q)}</span><span class="p num">+${fr(r1(x.p))} g protéines · ${r0(x.kcal)} kcal${x.fv ? ` · <span style="color:var(--ok)">${fr(r1(x.fv))} 🥦</span>` : ""}</span>${x.tip ? `<span class="muted small">${esc(x.tip)}</span>` : ""}</button>
      <button class="frow-add idea-plus" data-act="idea" data-id="${esc(x.id)}" data-meal="${meal}" aria-label="Ajouter ${esc(x.n)} au ${esc(mealLabel(meal).toLowerCase())}">${PLUS_SVG}</button>
      <button class="idea-x" data-act="idea-hide" data-id="${esc(x.id)}" aria-label="Ne plus proposer ${esc(x.n)}">✕</button></div>`).join("") || `<p class="muted small">Plus d'idée pour ce moment : réaffiche celles que tu as retirées ou ajoute les tiennes.</p>`}</div>`
      : `<p class="muted small">Protéines atteintes aujourd'hui (${r0(t.p)} g). Bravo !</p>`)
    + `<div class="row idea-tools">${gap > 5 ? `<button class="btn sm" data-act="idea-spin">🔄 Autres</button>` : ""}<button class="btn sm soft" data-act="suggest" ${SUG.busy ? "disabled" : ""}>✨ Idées de Claude</button><button class="btn sm" data-act="idea-form">${IDX.form ? "Fermer" : "＋ Mon idée"}</button></div>`
    + (SUG.busy ? `<p class="muted small">Claude réfléchit…</p>` : SUG.html ? `<div class="est">${SUG.html}</div>` : "")
    + (IDX.form ? ideaForm() : "")
    + (hidden || mine ? `<p class="muted small idea-foot">${mine ? `${mine} idée${mine > 1 ? "s" : ""} à toi` : ""}${mine && hidden ? " · " : ""}${hidden ? `${hidden} retirée${hidden > 1 ? "s" : ""} <button class="linkbtn" data-act="idea-unhide">Tout réafficher</button>` : ""}</p>` : "")
    + (IDX.msg ? `<p class="note">${esc(IDX.msg)}</p>` : "");
}
function ideaForm() {
  const opts = [...Object.values(S.foods).filter(f => !f.ean), ...baseFoods()].map(f => `<option value="${esc(f.name)}"></option>`).join("");
  return `<div class="idea-form">
    <div class="field"><label for="idN">Nom</label><input type="text" id="idN" list="idNl" maxlength="80" placeholder="Ex. Skyr, kiwi et graines de chia" autocomplete="off"><datalist id="idNl">${opts}</datalist></div>
    <div class="field"><label for="idQ">Quantité</label><input type="text" id="idQ" maxlength="80" placeholder="Ex. 150 g + 1 kiwi"></div>
    <div class="field"><label for="idT">Astuce (facultatif)</label><input type="text" id="idT" maxlength="120" placeholder="Ex. Prêt en 2 minutes"></div>
    <div class="grid2">
      <div class="field"><label for="idP">Protéines (g)</label><input type="number" id="idP" step="0.1" min="0" inputmode="decimal"></div>
      <div class="field"><label for="idK">Calories</label><input type="number" id="idK" step="1" min="0" inputmode="decimal"></div>
      <div class="field"><label for="idG">Glucides (g)</label><input type="number" id="idG" step="0.1" min="0" inputmode="decimal"></div>
      <div class="field"><label for="idL">Lipides (g)</label><input type="number" id="idL" step="0.1" min="0" inputmode="decimal"></div>
    </div>
    <div class="field"><span class="label">Plutôt pour</span><div class="chips" role="group" aria-label="Moments">${[["m", "Petit-déj"], ["r", "Repas"], ["g", "En-cas"]].map(([k, l]) => `<button class="chip sm" data-act="idea-fm" data-k="${k}" aria-pressed="true">${l}</button>`).join("")}</div></div>
    <p class="muted small">Tape le nom d'un de tes plats ou aliments pour remplir les valeurs.</p>
    <button class="btn primary" data-act="idea-save">Enregistrer l'idée</button></div>`;
}
function ideaFill() {
  const n = $("#idN")?.value.trim().toLowerCase(); if (!n) return;
  const f = [...Object.values(S.foods), ...baseFoods()].find(x => x.name.toLowerCase() === n); if (!f) return;
  $("#idQ").value = f.portion || ""; $("#idP").value = r1(f.p); $("#idK").value = r0(f.kcal); $("#idG").value = r1(f.g); $("#idL").value = r1(f.l);
  $("#idN").dataset.fv = f.fv || 0;
}
document.addEventListener("change", e => { if (e.target.id === "idN") ideaFill(); const k = e.target.dataset?.impsel; if (k != null && IMP.sel) {
  // two changes of the same food can't both apply: ticking one unticks the other
  if (e.target.checked) { const ch = IMP.data.changes, c = ch[num(k)]; if (c?.i >= 0) ch.forEach((x, j) => { if (j !== num(k) && x.i === c.i) IMP.sel.delete(j); }); IMP.sel.add(num(k)); } else IMP.sel.delete(num(k));
  renderMealSheet(); } });

/* ---------- long press ----------
   What opens lands under the finger that is still down: until it lifts, nothing there can be touched
   (html.pressing), or Android selects its text and shows its tooltip. The click that ends the press is dropped. */
let PRESSED = false;
const lpEnd = () => { document.documentElement.classList.remove("pressing"); if (PRESSED) setTimeout(() => { PRESSED = false; }, 60); };
["pointerup", "pointercancel", "touchend", "touchcancel"].forEach(t => addEventListener(t, lpEnd, true));
addEventListener("pointerdown", e => {
  PRESSED = false; lpEnd();
  // no tooltip under a finger: a button already has its label
  if (e.pointerType === "touch") for (let n = e.target.closest?.("button, .lpr, .lpr *"); n; n = n.parentElement?.closest("button, .lpr, .lpr *")) n.removeAttribute("title");
}, true);
addEventListener("click", e => { if (PRESSED) { PRESSED = false; e.preventDefault(); e.stopPropagation(); } }, true);
addEventListener("contextmenu", e => { if (PRESSED) e.preventDefault(); }, true);
function longPress(sel, fn, skipBtns) {
  $$(sel).forEach(r => {
    let t = 0;
    const stop = () => clearTimeout(t);
    r.classList.add("lpr");
    r.onpointerdown = e => {
      stop(); if (skipBtns && e.target.closest("button")) return;
      t = setTimeout(() => { PRESSED = true; document.documentElement.classList.add("pressing"); getSelection()?.removeAllRanges(); navigator.vibrate?.(25); fn(r); }, 450);
    };
    r.onpointerup = r.onpointerleave = r.onpointercancel = stop;
    r.oncontextmenu = ev => ev.preventDefault();
  });
}

/* ---------- render: meals (compact rows; tap a row for details) ---------- */
const MEAL_ICON = { pdj: "☕", dej: "🥗", gouter: "🍎", diner: "🍲" };
const MEAL_SHARE = { pdj: 0.25, dej: 0.35, gouter: 0.10, diner: 0.30 };
const mealSub = (d, m) => d.entries.filter(e => e.meal === m).reduce((a, e) => ({ k: a.k + e.kcal * e.qty, p: a.p + e.p * e.qty, g: a.g + e.g * e.qty, l: a.l + e.l * e.qty }), { k: 0, p: 0, g: 0, l: 0 });
function renderMeals() {
  const d = day(), tg = targets(d), due = new Set(mealsMissing());
  const photos = new Map(Object.values(S.foods).filter(f => ph(f.photo)).map(f => [f.name.toLowerCase(), ph(f.photo)]));
  $("#meals").innerHTML = `<h2>Repas</h2>` + MEALS.map(([m, label]) => {
    const es = d.entries.filter(e => e.meal === m), sub = mealSub(d, m);
    // the photo of the most caloric dish of this meal, if it has one
    const top = es.filter(e => photos.has(e.name.toLowerCase())).sort((a, b) => b.kcal * b.qty - a.kcal * a.qty)[0];
    const names = es.map(e => `<span class="ell">${isDef(e) ? "📌 " : ""}${esc(e.name)}</span>`).join("");
    const sh = MEAL_SHARE[m], mk = r0(tg.kcal * sh), kr = mk ? sub.k / mk : 0, C = 2 * Math.PI * 25;
    const ring = `<svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="25" fill="none" stroke="var(--sunk)" stroke-width="4"/>${kcalArcs(28, 25, 4, kr)}</svg>`;
    const mm = (l, v, target, c) => { const t2 = r0(target); return `<span><span class="bar mini">${macFill(v, t2, c, l !== "P")}</span><small class="num"><b style="color:${c}">${l}</b> ${r0(v)}/${t2}</small></span>`; };
    const isDue = due.has(m) && !es.length, skipped = !es.length && d.skip?.[m];
    return `<div class="mrow2${isDue ? " due" : ""}" data-act="open-meal" data-meal="${m}" role="button" tabindex="0" aria-label="Détail ${esc(label)}">
      <span class="mring">${ring}${top ? `<img class="mic mic-photo" src="${esc(photos.get(top.name.toLowerCase()))}" alt="">` : `<span class="mic" aria-hidden="true">${MEAL_ICON[m]}</span>`}</span>
      <span class="mtx"><b>${label}</b>
        <span class="muted small num mkc">${r0(sub.k)} / ${mk} kcal${es.length ? htags("", { parts: es.map(e => [e.name, entryHt(e)]) }) : ""}</span>
        ${es.length ? `<span class="mmac" aria-label="Protéines ${r0(sub.p)} sur ${r0(tg.p * sh)} g, glucides ${r0(sub.g)} sur ${r0(tg.g * sh)} g, lipides ${r0(sub.l)} sur ${r0(tg.l * sh)} g">${mm("P", sub.p, tg.p * sh, "var(--prot)")}${mm("G", sub.g, tg.g * sh, "var(--carb)")}${mm("L", sub.l, tg.l * sh, "var(--fat)")}</span>` : ""}
        ${names ? `<span class="muted small mnames">${names}</span>` : ""}
        ${isDue ? `<span class="m-due"><span>Pas encore noté</span><button class="chip sm" data-act="nudge-skip" data-meal="${m}">Pas pris</button></span>` : skipped ? `<span class="muted small">Pas pris</span>` : ""}
        ${planFor(S.date, m).map(({ x, i, w }) => `<button class="linkbtn plan-l" data-act="plan-eat" data-w="${w}" data-meal="${m}" data-i="${i}">📅 + ${esc(S.foods[x.id].name)} <span class="muted">(prévu cette semaine)</span></button>`).join("")}
      </span>
      <button class="plus" data-act="open-add" data-meal="${m}" aria-label="Ajouter au ${esc(label.toLowerCase())}">+</button>
    </div>`;
  }).join("");
  // long press on a meal: a small menu, Copier / Coller (not on its + and other buttons)
  longPress("#meals .mrow2", r => openMealMenu(r.dataset.meal), true);
}
/* ---------- copy a whole meal and paste it in another one (it adds, never replaces) ---------- */
let CLIP = null; // { meal, k (its day, null when received by a link), es (copies of its entries) }
const SHARE_ICO = '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>';
const clipInfo = es => `${es.length} aliment${es.length > 1 ? "s" : ""} · ${nf(es.reduce((a, e) => a + e.kcal * e.qty, 0))} kcal`;
function openMealMenu(m) {
  const es = day().entries.filter(e => e.meal === m);
  if (!es.length && !CLIP) return toast("Ce repas est vide : rien à copier ni à partager");
  $("#toastRoot").innerHTML = ""; // "Déjeuner reçu…" would hide the Coller button
  const btn = (act, ico, label, sub) => `<button class="btn big dm-2" data-act="${act}" data-meal="${m}">${SVG(ico)}<span>${label}<small class="num">${esc(sub)}</small></span></button>`;
  openModal(sheet(mealLabel(m), `<div class="dmenu">
    ${es.length ? btn("meal-copy", '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', "Copier", clipInfo(es)) : ""}
    ${es.length ? `<div class="dm-row">${btn("meal-share", SHARE_ICO, "Partager", "Texte et lien Nabooru")}${helpQ("mealshare")}</div>` : ""}
    ${CLIP ? btn("meal-paste", '<rect x="5" y="5" width="14" height="16" rx="2.5"/><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M12 10v6M9 13h6"/>', "Coller", `${mealLabel(CLIP.meal)}${CLIP.k === S.date ? "" : ` (${CLIP.k ? dayName(CLIP.k).toLowerCase() : "reçu"})`} · ${clipInfo(CLIP.es)}`) : ""}</div>`));
}
function copyMeal(m) {
  CLIP = { meal: m, k: S.date, es: clone(day().entries.filter(e => e.meal === m)) };
  closeModal(); toast("Copié. Appui long sur un repas pour coller.");
}
function pasteMeal(m) {
  if (!CLIP) return;
  const k = S.date, d = ensureDay(k), pn = { ids: [...PNU.ids], off: new Set(PNU.off) };
  const add = clone(CLIP.es).map(({ auto: _a, ...e }) => ({ ...e, id: uid(), meal: m })), ids = new Set(add.map(e => e.id));
  d.entries.push(...add); add.forEach(pnNoteUse);
  saveDay(); closeModal(); renderAll();
  toast(`${mealLabel(m)} : ${clipInfo(add)} en plus`, ["Annuler", () => {
    const x = S.days[k]; if (!x) return;
    x.entries = x.entries.filter(e => !ids.has(e.id)); PNU.ids = pn.ids; PNU.off = pn.off;
    save(); renderAll();
  }]);
}

/* ---------- default entries: noted by themselves at this meal each new day, until switched off ---------- */
const mealDefs = () => S.settings.mealDefs || {};
const lc = x => String(x || "").toLowerCase();
const isDef = e => (mealDefs()[e.meal] || []).some(x => lc(x.name) === lc(e.name));
function toggleDef(id) {
  const d = ensureDay(), e = d.entries.find(x => x.id === id); if (!e) return;
  const all = { ...mealDefs() }, cur = all[e.meal] || [], on = !isDef(e);
  if (on) { const { id: _i, auto: _a, ...snap } = e; all[e.meal] = [...cur, snap]; } else all[e.meal] = cur.filter(x => lc(x.name) !== lc(e.name));
  if (!all[e.meal].length) delete all[e.meal];
  S.settings.mealDefs = all;
  if (S.date === TODAY()) d.defDone = { ...(d.defDone || {}), [e.meal]: 1 };
  save(); renderAll();
  toast(on ? `Chaque jour, ${e.name} sera noté au ${mealLabel(e.meal).toLowerCase()}. Pour arrêter : appui long dessus.` : `${e.name} n'est plus noté par défaut`);
}
function applyDefaults() {
  const k = TODAY(), defs = Object.entries(mealDefs()).filter(([, l]) => l.length); if (!defs.length) return;
  let d = S.days[k], ch = false;
  for (const [m, list] of defs) {
    if (d?.defDone?.[m]) continue;
    if (d && (d.entries.some(e => e.meal === m) || d.skip?.[m])) { d.defDone = { ...(d.defDone || {}), [m]: 1 }; ch = true; continue; }
    d = ensureDay(k); d.defDone = { ...(d.defDone || {}), [m]: 1 }; ch = true;
    for (const x of list) {
      // a dish takes its current values (it may have been edited since)
      const f = Object.values(S.foods).find(f => lc(f.name) === lc(x.name));
      d.entries.push({ ...x, ...(f ? { kcal: r0(f.kcal), p: r1(f.p), g: r1(f.g), l: r1(f.l), fv: r1(f.fv || 0), portion: x.portion || f.portion || "" } : {}), id: uid(), meal: m, auto: 1 });
    }
  }
  if (ch) save();
}

/* ---------- favourite dishes and foods (by name, so they match everywhere) ---------- */
const favFoods = () => S.settings.favFoods || [];
const isFavF = n => favFoods().includes(lc(n));
const foodStar = n => `<button class="sess-fav" data-act="food-fav" data-n="${esc(n)}" aria-pressed="${isFavF(n)}" aria-label="${isFavF(n) ? "Retirer des favoris" : "Mettre en favori"}">⭐</button>`;

/* ---------- meal detail sheet ---------- */
let openMealId = null;
function openMeal(m) {
  if (IMP.meal !== m) IMP = {};
  if (openMealId !== m) MS.sel = null;
  openModal(sheet(mealLabel(m), `<div id="mealSheet"></div>`), () => { openMealId = null; });
  openMealId = m;
  renderMealSheet();
}
const MS = { open: null, ing: null, sel: null, ingDel: null };
const macPie = (p, g, l) => { const v = [[p * 4, "--prot"], [g * 4, "--carb"], [l * 9, "--fat"]], tot = v.reduce((a, x) => a + x[0], 0); if (!tot) return "";
  const C = 2 * Math.PI * 8; let off = 0;
  return `<svg class="ms-pie" viewBox="0 0 22 22" aria-hidden="true">${v.map(([k, c]) => { const len = k / tot * C, o = off; off += len; return len ? `<circle cx="11" cy="11" r="8" fill="none" stroke="var(${c})" stroke-width="5" stroke-dasharray="${len} ${C}" stroke-dashoffset="${-o}" transform="rotate(-90 11 11)"/>` : ""; }).join("")}</svg>`; };
const macLine = (p, g, l, pie) => `<div class="ms-mac num" aria-label="Protéines ${fr(r1(p))} g, glucides ${fr(r1(g))} g, lipides ${fr(r1(l))} g"><span><i style="color:var(--prot)">Prot.</i><b style="color:var(--prot)">${fr(r1(p))}</b></span><span><i style="color:var(--carb)">Gluc.</i><b style="color:var(--carb)">${fr(r1(g))}</b></span><span><i style="color:var(--fat)">Lip.</i><b style="color:var(--fat)">${fr(r1(l))}</b></span>${pie ? macPie(p, g, l) : ""}</div>`;
// the recipe kept on the entry (dish since deleted or renamed) comes first, else the dish of the same name
const dishOfEntry = e => e.dish?.ings?.length ? e.dish : Object.values(S.foods).find(f => f.ings?.length && f.name.toLowerCase() === String(e.name).toLowerCase());
// before a dish disappears (deleted or renamed), past meals keep a copy of its recipe so their details stay visible
function keepDishInDays(f, before) {
  if (!f?.ings?.length) return;
  const n = lc(f.name), snap = { ings: clone(f.ings), serv: f.serv || 1, ...(f.tips?.length ? { tips: clone(f.tips) } : {}) };
  for (const [k, d] of Object.entries(S.days)) if (!before || k < before) for (const e of d.entries || []) if (!e.dish && lc(e.name) === n) e.dish = snap;
  if (before) return;
  for (const list of Object.values(S.settings.mealDefs || {})) for (const x of list) if (!x.dish && lc(x.name) === n) x.dish = snap;
}
// today's entries of an edited dish (counted in portions) take its new values
function syncTodayDish(o, f) {
  const d = S.days[TODAY()]; if (!d) return;
  for (const e of d.entries || []) if (!e.dish && lc(e.name) === lc(f.name) && !e.g0 && r0(e.kcal) === r0(o.kcal))
    Object.assign(e, { kcal: r0(f.kcal), p: r1(f.p), g: r1(f.g), l: r1(f.l), fv: r1(f.fv || 0), portion: f.portion || e.portion });
}
// ingredients of a dish entry, scaled to what was eaten (qty portions out of the dish's servings)
function entryIngs(e) {
  const f = dishOfEntry(e); if (!f) return "";
  const k = num(e.qty, 1) / Math.max(1, num(f.serv, 1));
  const ho = it => ({ g: it.unit === "g" ? num(it.amount) * k : 0, src: it.src }), its = f.ings.map(it => htagTot(it.name, ho(it)).tot), ctx = { tot: {}, max: {} };
  for (const t of its) for (const [mk] of MICRO) { ctx.tot[mk] = (ctx.tot[mk] || 0) + (t[mk] || 0); ctx.max[mk] = Math.max(ctx.max[mk] || 0, t[mk] || 0); }
  return `<div class="ms-ings">${f.ings.map((it, i) => {
    const sc = { ...it, amount: num(it.amount) * k }, v = ingVals(sc), key = e.id + ":" + i, open = MS.ing === key, del = MS.ingDel === key && f.ings.length > 1;
    const row = `<button class="ms-ing" data-act="ms-ing" data-k="${key}" aria-expanded="${open}">
      <span class="ms-ing-n">${esc(it.name)}${ingDots(f.ings, i)}</span><span class="muted small num ms-ing-a">${htags(it.name, { ...ho(it), ctx })}${esc(ingLabel(sc))}</span>
      ${open ? `<span class="ms-ing-d"><b class="num">${r0(v.kcal)} kcal</b>${macLine(v.p, v.g, v.l)}</span>` : ""}</button>`
      + (open ? (q => `<div class="ms-ing-q"><span class="qty"><button data-act="ms-ing-q" data-k="${key}" data-d="-1" aria-label="Moins">−</button><input type="number" inputmode="decimal" min="0" step="any" class="num" data-k="${key}" value="${q.v}" aria-label="Quantité de ${esc(it.name)} dans ce repas"><button data-act="ms-ing-q" data-k="${key}" data-d="1" aria-label="Plus">+</button></span><span class="muted small">${q.u}</span></div>`)(ingEatQ(sc)) : "");
    return del ? `<div class="ms-ingr">${row}<button class="icobtn danger sm" data-act="ms-ing-del" data-k="${key}" aria-label="Retirer ${esc(it.name)} de ce repas" title="Retirer de ce repas">${TRASH_SVG}</button></div>` : row;
  }).join("")}${f.note ? noteHtml(f.note, false) : ""}${f.tips?.length ? tipsHtml(f.tips, false) : ""}</div>`;
}
const fmtSize = (v, ml) => v >= 1000 ? fr(r1(v / 1000)) + (ml ? " L" : " kg") : r0(v) + (ml ? " ml" : " g");
function rememberUnit(name, ml) {
  const bf = baseFoods(true).find(x => x.name.toLowerCase() === String(name).toLowerCase()); if (!bf) return;
  const cur = S.base[bf.id] || {};
  S.base[bf.id] = { ...cur, ml, unitSet: true, ...(cur.portion || bf.custom ? { portion: String(cur.portion || bf.portion).replace(ml ? /(\d)\s*g(?![a-zà-ÿœ])/ : /(\d)\s*ml\b/, ml ? "$1 ml" : "$1 g") } : {}) };
  save();
}
// what was eaten of an entry: "2 parts · 480 g" for a dish, "120 g" or "1 pot" for a food
function entryAmt(e) {
  const a = entryAmount(e), dsh = dishOfEntry(e);
  if (!dsh) return a ? fmtSize(a.g0 * e.qty, a.ml) : xTxt(e.qty, e);
  const serv = Math.max(1, num(dsh.serv, 1)), g = a?.g0 || dishPartWeight({ name: e.name })?.g0;
  return `${e.qty === 1 && serv > 1 ? `1 part (1/${serv})` : `${fr(r1(e.qty))} part${e.qty > 1 ? "s" : ""}`}${g ? " · " + fmtSize(g * e.qty, a?.ml) : ""}`;
}
// rows: icon, name, amount, kcal. Tap = change the amount; hold (or "Sélectionner") = pick several, e.g. to make a dish of them
function renderMealSheet() {
  const el = $("#mealSheet"); if (!el || !openMealId) return;
  const m = openMealId, d = day(), tg = targets(d), es = d.entries.filter(e => e.meal === m), sub = mealSub(d, m), K = kindMaps();
  const y = S.days[addDays(S.date, -1)], yHas = y && y.entries.some(e => e.meal === m);
  if (MS.sel) for (const id of [...MS.sel]) if (!es.some(e => e.id === id)) MS.sel.delete(id);
  const sel = MS.sel;
  const sh = el.closest(".sheet"), h0 = sh ? sh.offsetHeight : 0; // the sheet sits at the bottom: while selecting, it keeps its height so the rows stay put
  const mac = (k, v, c) => `<div class="ms-m"><b class="num" style="color:${c}">${r0(v)} g</b><span class="muted small">${k}</span></div>`;
  el.innerHTML = `
    <div class="ms-top"><div class="ms-m"><b class="num">${r0(sub.k)}</b><span class="muted small">kcal / ${r0(tg.kcal * MEAL_SHARE[m])}</span></div>
      ${mac("Protéines", sub.p, "var(--prot)")}${mac("Glucides", sub.g, "var(--carb)")}${mac("Lipides", sub.l, "var(--fat)")}</div>
    ${macroStack(sub.p, sub.g, sub.l)}
    <div class="ms-list">${es.length ? es.map(e => {
      const a = entryAmount(e), dsh = dishOfEntry(e), on = !!sel?.has(e.id), amt = entryAmt(e), serv = dsh ? Math.max(1, num(dsh.serv, 1)) : 1;
      return `<div class="ms-e2${dsh ? " is-dish" : ""}${on ? " sel" : ""}">
        <div class="ms-row" role="button" tabindex="0" data-act="ms-tap" data-id="${e.id}" aria-label="${esc(e.name)}${sel ? (on ? ", sélectionné" : "") : dsh ? " : voir les ingrédients" : " : changer la quantité"}">${sel ? `<span class="ms-ck" aria-hidden="true">${on ? SVG('<path d="m6 12.5 4 4 8-9"/>') : ""}</span>` : foodAva(dsh ? { dish: dsh } : kindOf(e, K))}
          <span class="ms-t"><b>${isDef(e) ? `<span title="Noté chaque jour">📌</span> ` : ""}${esc(e.name)}</b>${dsh && !sel ? `<span class="ms-sub"><button class="ms-qty num" data-act="ms-qty" data-id="${e.id}" aria-label="Changer la quantité : ${esc(amt)}">${esc(amt)}${SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>', "ico")}</button>${htags(e.name, { dish: dsh, k: e.qty / serv })}</span>` : `<span class="muted small num">${esc(amt)}${htags(e.name, dsh ? { dish: dsh, k: e.qty / serv } : { g: a ? a.g0 * e.qty : 0, mi: e.mi })}</span>`}</span></div>
        <div class="ms-ft" data-act="${sel || !dsh ? "ms-tap" : "ms-open"}" data-id="${e.id}"><b class="num ms-kc">${r0(e.kcal * e.qty)}<small>kcal</small></b>${macLine(e.p * e.qty, e.g * e.qty, e.l * e.qty, true)}${dsh && !sel ? `<button class="ms-ingt" data-act="ms-open" data-id="${e.id}" aria-expanded="${MS.open === e.id}">${dsh.ings.length} ingrédients <span aria-hidden="true">${MS.open === e.id ? "▴" : "▾"}</span></button>` : ""}</div>
        ${MS.open === e.id && !sel ? entryIngs(e) + `<div class="ms-delr">${isDef(e) ? `<span class="ms-repl"><button class="btn sm" data-act="ms-repl" data-id="${e.id}">⇄ Remplacer ce jour</button>${helpQ("pinday")}</span>` : ""}<button class="icobtn danger ms-del" data-act="ms-del" data-id="${e.id}" aria-label="Retirer ${esc(e.name)} du repas" title="Retirer du repas">${TRASH_SVG}</button></div>` : ""}
      </div>`; }).join("") : `<p class="muted small">Rien pour l'instant.</p>`}</div>
    ${sel ? (() => { const one = sel.size === 1 ? es.find(e => sel.has(e.id)) : null;
      return `<div class="msel"><div class="msel-h"><b class="num">${sel.size ? `${sel.size} sélectionné${sel.size > 1 ? "s" : ""}` : "Touche pour sélectionner"}</b><button class="linkbtn" data-act="ms-sel-off">Annuler</button></div>
      <div class="msel-b">${one ? `<button class="btn${isDef(one) ? " soft" : ""}" data-act="ms-def" data-id="${one.id}" aria-pressed="${isDef(one)}">📌 ${isDef(one) ? "Noté chaque jour" : `Chaque jour au ${esc(mealLabel(m).toLowerCase())}`}</button>`
        : sel.size > 1 ? `<button class="btn primary" data-act="ms-to-dish">${ic("pot")} Créer un plat</button>` : ""}
        ${sel.size ? `<button class="btn danger" data-act="ms-sel-del">${TRASH_SVG} Retirer${sel.size > 1 ? ` (${sel.size})` : ""}</button>` : ""}</div></div>`; })() : ""}
    ${sel ? "" : `<div class="ms-acts2"><button class="btn primary big" data-act="open-add" data-meal="${m}">${PLUS_SVG} Ajouter</button>
      ${yHas ? `<button class="btn" data-act="copy-y" data-meal="${m}">↺ Comme hier</button>` : ""}
      ${es.length > 1 ? `<button class="btn" data-act="ms-sel-on" aria-label="Sélectionner plusieurs aliments">${SVG('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>')}</button>` : ""}</div>`}
    ${es.length && !sel ? `<div class="imp">
      ${IMP.meal === m && IMP.k === S.date ? renderImp() : `<div class="row" style="flex-wrap:nowrap;gap:8px"><button class="btn soft wide" data-act="imp-meal">✨ Améliorer mon repas avec Claude</button>${helpQ("imp")}</div>`}
    </div>` : ""}`;
  if (sh) sh.style.minHeight = sel ? Math.max(h0, parseFloat(sh.style.minHeight) || 0) + "px" : "";
  // long press on a row starts the selection
  longPress("#mealSheet .ms-row", r => { MS.sel = MS.sel || new Set(); MS.sel.add(r.dataset.id); renderMealSheet(); });
  $$("#mealSheet .ms-ing-q input").forEach(inp => { inp.onchange = () => entryIngSet(inp.dataset.k, inp.value); });
  // long press on an ingredient of a dish: a trash to take it out of this meal only (the recipe stays as it is)
  longPress("#mealSheet .ms-ing", r => { MS.ingDel = r.dataset.k; renderMealSheet(); });
}
// an ingredient of a dish entry, scaled to what was eaten ("entryId:index")
function ingAt(key) {
  const [id, i] = key.split(":"), e = day().entries.find(x => x.id === id), f = e && dishOfEntry(e), it = f?.ings[num(i)]; if (!it) return {};
  return { ...it, amount: num(it.amount) * num(e.qty, 1) / Math.max(1, num(f.serv, 1)) };
}
// amount of an ingredient as typed in a meal: grams, ml or portions
const ingEatQ = it => it.unit === "g" ? (it.ml ? { v: r0(num(it.amount) / (it.dens || 1)), u: "ml", step: 10 } : { v: r0(num(it.amount)), u: "g", step: num(it.amount) < 50 ? 5 : 10 })
  : { v: r1(num(it.amount)), u: num(it.amount) > 1 ? "portions" : "portion", step: 0.5 };
// a new amount for an ingredient of a dish in one meal: the entry keeps its own copy of the recipe, its values follow
function entryIngSet(key, eaten) {
  const [id, i] = key.split(":"), dd = ensureDay(), e = dd.entries.find(x => x.id === id), f = e && dishOfEntry(e); if (!f) return;
  const it0 = f.ings[num(i)]; if (!it0) return;
  const k = num(e.qty, 1) / Math.max(1, num(f.serv, 1)), raw = Math.max(0, num(eaten));
  const amount = (it0.unit === "g" && it0.ml ? raw * (it0.dens || 1) : raw) / (k || 1);
  if (Math.abs(amount - num(it0.amount)) < 1e-6) return;
  const before = ingTotal(f.ings), ings = clone(f.ings); ings[num(i)].amount = Math.round(amount * 10) / 10; const after = ingTotal(ings);
  e.dish = { ings, serv: f.serv || 1, ...(f.tips?.length ? { tips: clone(f.tips) } : {}), ...(f.photo ? { photo: f.photo } : {}) };
  for (const m of ["kcal", "p", "g", "l", "fv"]) e[m] = before[m] > 0 ? (m === "kcal" ? r0(num(e[m]) * after[m] / before[m]) : r1(num(e[m]) * after[m] / before[m])) : r1(after[m] / Math.max(1, num(f.serv, 1)));
  saveDay(); renderMealSheet(); renderAll();
}
// an ingredient taken out of a dish in one meal: the entry keeps its own copy of the recipe, its values follow
function entryIngDel(key) {
  const [id, i] = key.split(":"), dd = ensureDay(), e = dd.entries.find(x => x.id === id), f = e && dishOfEntry(e); if (!f || f.ings.length < 2) return;
  const before = ingTotal(f.ings), ings = clone(f.ings), gone = ings.splice(num(i), 1)[0], after = ingTotal(ings);
  e.dish = { ings, serv: f.serv || 1, ...(f.tips?.length ? { tips: clone(f.tips) } : {}), ...(f.photo ? { photo: f.photo } : {}) };
  for (const m of ["kcal", "p", "g", "l", "fv"]) if (before[m] > 0) e[m] = m === "kcal" ? r0(num(e[m]) * after[m] / before[m]) : r1(num(e[m]) * after[m] / before[m]);
  MS.ingDel = MS.ing = null; saveDay(); renderMealSheet(); renderAll(); toast(gone.name + " retiré de ce repas");
}
// selected entries of a meal → a new dish, its ingredients in the amounts eaten (a dish among them gives its own ingredients)
function dishFromEntries(ids) {
  const es = day().entries.filter(e => ids.has(e.id)); if (!es.length) return;
  const ings = [], base = baseFoods(true);
  for (const e of es) {
    const dsh = dishOfEntry(e);
    if (dsh?.ings?.length) { const k = num(e.qty, 1) / Math.max(1, num(dsh.serv, 1)); for (const it of dsh.ings) ings.push({ ...clone(it), amount: Math.round(num(it.amount) * k * 10) / 10 }); continue; }
    const a = entryAmount(e), bf = base.find(x => lc(x.name) === lc(e.name)), src = bf ? { src: bf.id, units: bf.units || [] } : { units: [] };
    if (a) { const k = 1 / a.g0; ings.push({ name: e.name.slice(0, 80), unit: "g", amount: r0(a.g0 * num(e.qty, 1)), ...(a.ml ? { ml: true, dens: 1 } : {}), ...src, b: { kcal: e.kcal * k, p: e.p * k, g: e.g * k, l: e.l * k, fv: (e.fv || 0) * k } }); }
    else ings.push({ name: e.name.slice(0, 80), unit: "x", amount: num(e.qty, 1), portion: e.portion || "1 portion", b: { kcal: e.kcal, p: e.p, g: e.g, l: e.l, fv: e.fv || 0 } });
  }
  const m = es[0].meal;
  DD = { id: null, name: "", portion: "", serv: 1, ings, manual: { kcal: 0, p: 0, g: 0, l: 0, fv: 0 }, ean: "", recipe: "", photo: "", url: "", types: m === "pdj" ? ["pdj"] : m === "gouter" ? ["gouter"] : ["repas"], tips: [], msg: "", imp: null, aiOpen: false };
  MS.sel = null; showDish(); $("#dName")?.focus();
}
/* ---------- "improved version" of a meal ---------- */
let IMP = {};
const fmtGain = n => (n >= 0 ? "+" : "") + r0(n);
// sel: the changes ticked (a meal's tips can be chosen one by one); without it, plain list
function changesHtml(ch, sel) {
  const body = c => `<span class="chg-t ${c.type}">${c.type === "ajout" ? "+ Ajout" : c.type === "marque" ? "🏷️ Marque" : sel ? "⇄ Variante" : "⇄ Remplacement"}</span>
    <div><b>${c.avant ? `${esc(c.avant)} → ` : ""}${esc(c.apres)}</b>${c.gainP ? ` <span class="gain num">${fmtGain(c.gainP)} g prot.</span>` : ""}<br><span class="muted small">${esc(c.pourquoi)}</span></div>`;
  return `<div class="chg">${ch.map((c, k) => sel ? `<label class="chg-i chg-sel"><input type="checkbox" data-impsel="${k}" ${sel.has(k) ? "checked" : ""}>${body(c)}</label>` : `<div class="chg-i">${body(c)}</div>`).join("")}</div>`;
}
// the meal with only the ticked changes
function impItems() {
  const r = IMP.data; if (!r?.orig) return r?.items || [];
  const items = r.orig.map(x => ({ ...x }));
  r.changes.forEach((c, k) => { if (!IMP.sel.has(k)) return; if (c.i >= 0) items[c.i] = { ...c.item }; else items.push({ ...c.item }); });
  return items;
}
function beforeAfter(a, b) {
  const cell = (lab, x, y, unit, c) => `<div class="ba-c"><span class="muted small">${lab}</span><span class="num"><span class="muted">${r0(x)}</span> → <b style="color:${c}">${r0(y)}</b>${unit}</span></div>`;
  return `<div class="ba">${cell("Protéines", a.p, b.p, " g", "var(--prot)")}${cell("Calories", a.k, b.k, "", "var(--ink)")}${cell("Fruits/lég.", a.fv, b.fv, "", "var(--ok)")}</div>`;
}
function renderImp() {
  if (IMP.loading) return `<p class="muted small">✨ Claude cherche des astuces…</p>`;
  if (IMP.error) return `<p class="note">${esc(IMP.error)}</p><button class="btn soft sm" data-act="imp-meal">Réessayer</button>`;
  const r = IMP.data, before = mealSub(day(), IMP.meal), fvB = day().entries.filter(e => e.meal === IMP.meal).reduce((a, e) => a + (e.fv || 0) * e.qty, 0);
  const after = impItems().reduce((a, x) => ({ k: a.k + x.kcal, p: a.p + x.p, fv: a.fv + (x.fv || 0) }), { k: 0, p: 0, fv: 0 }), n = IMP.sel.size;
  return `<div class="impbox"><b>✨ ${esc(r.titre)}</b>
    ${beforeAfter({ k: before.k, p: before.p, fv: fvB }, after)}
    ${changesHtml(r.changes, IMP.sel)}
    <p class="muted small">${esc(r.comment)}</p>
    <div class="actions"><button class="btn primary sm" data-act="imp-apply" ${n ? "" : "disabled"}>Appliquer${r.changes.length > 1 ? ` (${n})` : ""}</button><button class="btn sm" data-act="imp-save">Garder comme plat</button><button class="btn ghost sm" data-act="imp-meal">Autre idée</button><button class="btn ghost sm" data-act="imp-close">Fermer</button></div></div>`;
}
// Open Food Facts: for each food weighed in grams, the same kind of product from another brand with clearly more protein
// for about the same calories (searched while Claude thinks; nothing if Open Food Facts is slow or offline)
async function brandSwaps(es, sameFood) {
  const out = [], cands = es.map((e, i) => ({ e, i })).filter(({ e }) => num(e.g0) > 0 && !dishOfEntry(e)).slice(0, 4);
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 9000);
  await Promise.all(cands.map(async ({ e, i }) => {
    const title = String(e.name).split(" · ")[0].trim(), q = title.split(/\s+/).slice(0, 4).join(" ");
    const grams = num(e.g0) * num(e.qty, 1), curP = e.p * e.qty / grams * 100, curK = e.kcal * e.qty / grams * 100;
    if (!curK) return;
    let list = []; try { list = await searchProducts(q, ctl.signal); } catch { return; }
    const best = list.filter(r => r.complete && !r.prepared && sameFood(title, r.title) && norm(r.name) !== norm(e.name)
        && r.p >= curP * 1.25 && r.p - curP >= 2 && r.kcal <= curK * 1.1)
      .sort((a, b) => b.p - a.p)[0];
    if (!best) return;
    const k = grams / 100, gainP = r0((best.p - curP) * k);
    if (gainP < 2) return;
    out.push({ type: "marque", i, item: { name: best.name, portion: `${r0(grams)} g`, kcal: r0(best.kcal * k), p: r1(best.p * k), g: r1(best.g * k), l: r1(best.l * k), fv: r1((e.fv || 0) * e.qty) },
      avant: e.name, apres: `${best.name} (${r0(grams)} g)`, pourquoi: `Open Food Facts : ${fr(r1(best.p))} g de protéines / 100 g au lieu de ${fr(r1(curP))} g, ${r0(best.kcal)} kcal au lieu de ${r0(curK)}.`, gainP });
  }));
  clearTimeout(to);
  return out;
}
async function improveCurrentMeal() {
  const m = openMealId, k = S.date, es = day().entries.filter(e => e.meal === m);
  IMP = { meal: m, k, loading: true }; renderMealSheet();
  try {
    const ai = await AI();
    const [data, swaps] = await Promise.all([
      ai.improveMeal(S.settings.apiKey, { items: es.map(e => ({ src: e.id, name: e.name, portion: (e.portion || "") + (e.qty !== 1 ? ` ×${e.qty}` : ""), kcal: r0(e.kcal * e.qty), p: r1(e.p * e.qty), g: r1(e.g * e.qty), l: r1(e.l * e.qty), fv: r1((e.fv || 0) * e.qty) })), prefs: S.settings.prefs }),
      brandSwaps(es, ai.sameFood).catch(() => [])]);
    // a brand from Open Food Facts and Claude's variant of the same food can't both apply: Claude's is ticked first
    const taken = new Set(data.changes.filter(c => c.i >= 0).map(c => c.i));
    data.changes.push(...swaps);
    const sel = new Set(data.changes.map((c, i) => (c.type === "marque" && taken.has(c.i) ? -1 : i)).filter(i => i >= 0));
    if (IMP.meal === m && IMP.k === k) IMP = { meal: m, k, data, sel };
  } catch (e) { if (IMP.meal === m) IMP = { meal: m, k, error: await aiMessage(e) }; }
  renderMealSheet();
}

function macroStack(p, g, l) {
  const kp = p * 4, kg = g * 4, kl = l * 9, kt = kp + kg + kl;
  if (!kt) return "";
  return `<div class="stack" role="img" aria-label="Protéines ${r1(p)} g, glucides ${r1(g)} g, lipides ${r1(l)} g"><i style="width:${kp / kt * 100}%;background:var(--prot)"></i><i style="width:${kg / kt * 100}%;background:var(--carb)"></i><i style="width:${kl / kt * 100}%;background:var(--fat)"></i></div>`;
}
/* ---------- render: move ---------- */
// the challenge stays the same all day (even after a reload); 🔄 or a new day picks another
let challengeIdx = 0;
function challengeNow() {
  const c = S.settings.challenge, t = TODAY();
  if (c?.day === t && SESSIONS[c.i]) return (challengeIdx = c.i);
  challengeIdx = Math.floor(Math.random() * SESSIONS.length); S.settings.challenge = { day: t, i: challengeIdx }; save();
  return challengeIdx;
}
function weekKeys(k) { const d = dateOf(k); const dow = (d.getDay() + 6) % 7; const mon = addDays(k, -dow); return Array.from({ length: 7 }, (_, i) => addDays(mon, i)); }
const isRenfo = a => a.renfo ?? a.type === "muscle";
// a day counts as a strength day from 25 minutes of renfo (mini-sessions add up)
const RENFO_MIN = 25;
const renfoMin = d => (d?.acts || []).filter(isRenfo).reduce((a, x) => a + num(x.min), 0);
const renfoOk = d => renfoMin(d) >= RENFO_MIN;
// a mini-session done without the timer: noted with its calories, and its minutes count toward the renfo day
function doneSess(s) {
  const was = renfoOk(day()), min = Math.max(1, Math.round(sessSec(s) / 60));
  logAct(s.name, min, s.met, s.type, "sess:" + s.id);
  const rm = renfoMin(day());
  toast(`${s.name} noté · ${actKcal(s.met, min)} kcal${s.type === "muscle" ? (renfoOk(day()) ? (was ? "" : " · 💪 journée renfo validée !") : ` · renfo ${rm}/${RENFO_MIN} min`) : ""}`);
}
const sessDone = id => day().acts.filter(a => a.actId === "sess:" + id).length;
// once done, the green label shows how many times; the round ＋ notes it once more
const doneBtn = (id, cls = "") => { const n = sessDone(id); return n ? `<span class="done-grp"><span class="btn done-b on ${cls}" role="status">✓ Fait${n > 1 ? " ×" + n : ""}</span><button class="icobtn done-more" data-act="done-sess" data-id="${id}" aria-label="Noter une fois de plus" title="Une fois de plus">${PLUS_SVG}</button></span>` : `<button class="btn done-b ${cls}" data-act="done-sess" data-id="${id}">✓ Fait</button>`; };
// a single exercise from the list, noted with the minutes you pick
const exDone = k => day().acts.filter(a => a.actId === "ex:" + k).length;
const EX_MIN = [2, 5, 10, 15, 20];
function exDo(k) {
  const n = exDone(k), open = LIBS.pick === k;
  return `<div class="ex-do">${n ? `<span class="btn done-b on" role="status">✓ Fait${n > 1 ? " ×" + n : ""}</span><button class="icobtn done-more" data-act="ex-pick" data-k="${k}" aria-label="Noter une fois de plus" title="Une fois de plus" aria-expanded="${open}">${PLUS_SVG}</button>`
    : `<button class="btn done-b" data-act="ex-pick" data-k="${k}" aria-expanded="${open}">✓ Fait</button>`}</div>
    ${open ? `<div class="ex-min" role="group" aria-label="Minutes"><span class="muted small">Minutes</span>${EX_MIN.map(m => `<button class="chip" data-act="ex-log" data-k="${k}" data-min="${m}">${m}</button>`).join("")}</div>` : ""}`;
}
function logEx(k, min) {
  const x = EX[k]; if (!x) return;
  const card = x.eq === "cardio", met = card ? 6 : x.eq === "assise" ? 1.8 : 3.5, was = renfoOk(day()), name = x.name.replace(/, (gauche|droit|côté gauche|côté droit)$/, "");
  logAct(name, min, met, card ? "cardio" : "muscle", "ex:" + k);
  const rm = renfoMin(day());
  toast(`${name} noté · ${actKcal(met, min)} kcal${card ? "" : renfoOk(day()) ? (was ? "" : " · 💪 journée renfo validée !") : ` · renfo ${rm}/${RENFO_MIN} min`}`);
}
const actIcon = a => a.actId?.startsWith("sess:") || a.actId?.startsWith("ex:") ? (isRenfo(a) ? "💪" : "⏱️") : (ACTS.find(x => x.id === a.actId)?.icon || (isRenfo(a) ? "💪" : "🏃‍♀️"));
const exNames = s => [...new Set(s.steps.filter(x => !isRest(x[0])).map(x => EX[x[0]].name))];
const exKeys = s => [...new Set(s.steps.map(x => x[0]).filter(k => !isRest(k)))];
let chEx = null; // exercise unfolded on the défi card: session id + exercise key
// repeated block of a session: { n: rounds, steps: one round }
function sessRounds(s) {
  const L = s.steps.length;
  for (let p = 1; p <= L / 2; p++) {
    if (L % p) continue;
    if (s.steps.every((x, i) => x[0] === s.steps[i % p][0] && x[1] === s.steps[i % p][1])) return { n: L / p, steps: s.steps.slice(0, p) };
  }
  return { n: 1, steps: s.steps };
}
const secTxt = sec => sec >= 60 && sec % 60 === 0 ? sec / 60 + " min" : sec >= 60 ? `${Math.floor(sec / 60)} min ${sec % 60}` : sec + " s";
function recentActs() {
  const seen = new Set(), out = [];
  for (const k of Object.keys(S.days).sort().reverse()) for (const a of [...(S.days[k].acts || [])].reverse()) {
    const key = (a.actId || a.name) + "|" + (a.detail || "") + "|" + a.min; if (seen.has(key)) continue; seen.add(key); out.push(a);
    if (out.length >= 4) return out;
  }
  return out;
}
// Favourite activities, stored in settings (so they travel with backups).
const favs = () => S.settings.favActs || [];
const favLabel = f => f.detail || ACTS.find(x => x.id === f.actId)?.name || f.name;
const favKey = f => [f.actId, (f.detail || "").trim().toLowerCase(), f.min, f.intensity].join("|");
const defIntensity = ac => ac.group ? 2 : 1; // Aquatonic classes default to "Soutenue"
function favFromLG() { return { id: uid(), actId: LG.actId, detail: LG.detail.trim().slice(0, 80), min: LG.min, intensity: LG.intensity, kcal: r0(LG.kcal), kcalMode: LG.kcalMode, renfo: LG.renfo }; }
// your last different activities (not favourites), to note again in one tap
function habitActs() {
  const out = [], seen = new Set(favs().map(f => `${f.actId}|${f.detail || ""}|${f.min}`));
  for (const k of Object.keys(S.days).filter(k => k < TODAY()).sort().reverse()) {
    for (const a of S.days[k].acts || []) {
      if (!a.actId || String(a.actId).startsWith("sess:") || !ACTS.some(x => x.id === a.actId)) continue;
      const key = `${a.actId}|${a.detail || ""}|${a.min}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ actId: a.actId, detail: a.detail || "", min: a.min, intensity: a.intensity ?? 1, kcalMode: a.kcalMode === "auto" ? "auto" : "manual", kcal: a.kcal, renfo: !!a.renfo });
      if (out.length >= 4) return out;
    }
    if (out.length >= 4) break;
  }
  return out;
}
function logFav(f) {
  const ac = ACTS.find(x => x.id === f.actId) || ACTS.find(x => x.id === "autre");
  const kcal = f.kcalMode === "auto" ? actKcal(ac.met[f.intensity ?? 1], f.min) : f.kcal;
  const dd = ensureDay(), rec = { id: uid(), actId: ac.id, name: ac.name, detail: f.detail || "", min: f.min, intensity: f.intensity ?? 1, kcal, kcalMode: f.kcalMode, renfo: f.renfo, type: f.renfo ? "muscle" : "cardio" };
  if (wornDefault()) rec.worn = true;
  dd.acts.push(rec);
  saveDay(); renderAll(); if (!warnWatchDup(dd, rec)) toast(`${favLabel(f)} · ${f.min} min noté`);
}
function openFavManage() {
  openModal(sheet("Mes favoris", `<div id="favList" class="alist"></div><p class="muted small">Pour modifier un favori, enregistre l'activité avec les bons réglages en cochant « ⭐ Favori », puis retire l'ancien ici.</p>`));
  renderFavManage();
}
function renderFavManage() {
  const el = $("#favList"); if (!el) return;
  el.innerHTML = favs().length ? favs().map((f, i) => `<div class="arow" style="grid-template-columns:46px 1fr auto;cursor:default"><span class="mic">${actIcon(f)}</span>
      <span class="mtx"><b>${esc(favLabel(f))}</b><span class="muted small num">${f.min} min · ${(ACTS.find(a => a.id === f.actId)?.hint || INTENSITY)[f.intensity ?? 1][0].toLowerCase()}${f.renfo ? " · renfo" : ""}</span></span>
      <span class="row" style="flex-wrap:nowrap;gap:2px"><button class="btn ghost sm" data-act="fav-up" data-i="${i}" aria-label="Monter" ${i ? "" : "disabled"}>↑</button><button class="btn ghost sm danger" data-act="fav-del" data-id="${f.id}" aria-label="Retirer">✕</button></span></div>`).join("")
    : `<p class="muted small">Aucun favori.</p>`;
}
// ⌚ line of the Activités screen: connect, sync state, settings
function watchBar() {
  loadGis().catch(() => {}); // ready before the tap that needs it
  if (!watchOn()) return `<div class="w-bar"><button class="btn soft sm" data-act="watch-connect">⌚ Connecter ma montre</button>${helpQ("watch")}</div>`;
  const w = S.settings.watch, hm = w.at ? new Date(w.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "";
  const today = w.at && keyOf(new Date(w.at)) === TODAY();
  const lab = WS.busy ? "⌚ Synchro…" : !hasToken() ? "⌚ Toucher pour synchroniser" : WS.err ? "⌚ Réessayer" : `⌚ ${today ? "Synchro " + hm : "Synchroniser"}`;
  return `<div class="w-bar"><button class="chip w-sync${!hasToken() && !WS.busy ? " due" : ""}" data-act="watch-tap" ${WS.busy ? "disabled" : ""}>${lab}</button>${helpQ("watch")}<button class="icobtn w-set" data-act="watch-open" aria-label="Réglages de la montre" title="Ma montre">${GEAR_SVG}</button></div>`;
}
function renderMove() {
  const d = day(), tg = targets(d), s = SESSIONS[challengeNow()], goal = S.settings.moveGoal || 30;
  const mins = d.acts.reduce((a, x) => a + x.min, 0), pct = Math.min(1, mins / goal), C = 2 * Math.PI * 52, wa = watchKcal(d);
  $("#moveToday").innerHTML = `
    <h2>Activités du jour${helpQ("movetoday")}</h2>
    <div class="mv-top">
      <div class="ring sm" role="img" aria-label="${mins} minutes sur ${goal}">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="none" stroke="var(--sunk)" stroke-width="11"/>
        <circle cx="60" cy="60" r="52" fill="none" stroke="var(--accent)" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 60 60)"/></svg>
        <div class="c"><span class="big num">${mins}</span><span class="muted small">/ ${goal} min</span></div>
      </div>
      <div class="mv-stats">
        ${wa ? `<div><b class="num">${nf(wa.act)}</b><span>kcal actives<small class="num">${nf(wa.total)} au total</small></span></div>`
          : `<div><b class="num">${d.acts.reduce((a, x) => a + (x.kcal || 0), 0)}</b><span>kcal dépensées</span></div>`}
        <div><b class="num">${d.acts.length}</b><span>activité${d.acts.length > 1 ? "s" : ""}</span></div>
        <div><b class="num">${renfoOk(d) ? "✓" : renfoMin(d) ? `${renfoMin(d)}/${RENFO_MIN}` : "–"}</b><span>min renfo</span></div>
        ${watchOn() && d.watch?.steps ? `<div><b class="num">${d.watch.steps.toLocaleString("fr-FR")}</b><span>pas 👣</span></div>` : ""}
      </div>
    </div>
    ${watchBar()}
    <button class="btn primary wide" data-act="log-open">+ Enregistrer une activité</button>
    ${d.acts.length ? `<div class="alist">${[...d.acts].sort((a, b) => (a.start || 0) - (b.start || 0)).map(a => `<div class="arow" data-act="act-edit" data-id="${a.id}" role="button" tabindex="0">
        <span class="mic" aria-hidden="true">${actIcon(a)}</span>
        <span class="mtx"><b>${esc(a.name)}</b>${a.detail ? `<span class="muted small">${esc(a.detail)}</span>` : ""}<span class="muted small num">${a.src === "watch" ? `<span class="w-badge" title="Mesuré par ta montre">⌚ ${new Date(a.start).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span> · ` : ""}${a.min} min · ${a.kcal} kcal${isRenfo(a) ? ` · <span class="tag muscle">renfo</span>` : ""}</span></span>
        <span class="chev" aria-hidden="true">›</span></div>`).join("")}</div>`
      : ""}
    ${tg.sport && tg.bonus.kcal > 0 ? `<span class="pill ok mv-bonus num">+${tg.bonus.kcal} kcal sur l'Assiette</span>` : ""}`;

  $("#challenge").innerHTML = `
    <div class="ch-h"><span class="label">Défi du moment · ${Math.max(1, Math.round(sessSec(s) / 60))} min</span>${favStar(s.id)}</div>
    <h2><button class="ch-t" data-act="sess-open" data-id="${s.id}">${esc(s.name)} <span class="chev" aria-hidden="true">›</span></button></h2>
    <div class="ch-meta"><span>🎯 ${esc(s.target)}</span>${sessGear(s) ? sessEqs(s).filter(e => GEAR.includes(e)).map(e => `<span class="muted">${(EQUIP.find(q => q[0] === e) || [, "", ""])[1]} ${esc((EQUIP.find(q => q[0] === e) || [, , EQ_SHORT[e]])[2])}</span>`).join("") : `<span class="muted">📍 ${esc(s.when)}</span>`}</div>
    <ol class="ch-ex">${exKeys(s).map((k, i) => `<li><button class="ch-exb" data-act="ch-ex" data-k="${k}" aria-expanded="${chEx === s.id + k}"><span class="ch-n num">${i + 1}</span><span class="ch-exn">${esc(EX[k].name)}</span><span class="chev" aria-hidden="true">${chEx === s.id + k ? "▴" : "▾"}</span></button>${chEx === s.id + k ? `<p class="ch-how">${esc(EX[k].how)}${EX[k].load ? `<br>🎒 ${esc(EX[k].load)}` : ""}</p>` : ""}</li>`).join("")}</ol>
    <div class="ch-acts"><button class="btn primary" data-act="start" data-id="${s.id}">▶ Lancer</button>${doneBtn(s.id)}<button class="btn ghost" data-act="reroll" aria-label="Autre défi">${SVG('<path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5M20 3.5v5h-5"/>')}</button></div>`;

  const wk = weekKeys(S.date), today = TODAY(), rMin = wk.map(k => renfoMin(S.days[k])), n = rMin.filter(x => x >= RENFO_MIN).length, tMin = wk.includes(today) ? rMin[wk.indexOf(today)] : RENFO_MIN;
  $("#renfoWeek").innerHTML = `
    <div class="card-h"><h2>Renforcement cette semaine${helpQ("renfo")}</h2><span class="pill ${n >= 3 ? "ok" : ""} num">${n} / 3 jours</span></div>
    <div class="week7">${wk.map((k, i) => `<div class="wd ${rMin[i] >= RENFO_MIN ? "on" : rMin[i] ? "part" : ""} ${k === today ? "today" : ""}" style="--rp:${Math.min(100, rMin[i] / RENFO_MIN * 100)}%"><span class="wd-c">${rMin[i] >= RENFO_MIN ? "💪" : rMin[i] ? `<small class="num">${rMin[i]}</small>` : ""}</span><span class="wd-l">${"LMMJVSD"[i]}</span></div>`).join("")}</div>
    ${n < 3 && tMin < RENFO_MIN ? `<div><button class="btn soft sm" data-act="renfo-go">💪 ${tMin ? `Encore ${RENFO_MIN - tMin} min aujourd'hui` : "Une mini-séance renfo"}</button></div>` : ""}`;

  const wmin = wk.map(k => (S.days[k]?.acts || []).reduce((a, x) => a + num(x.min), 0)), wtot = wmin.reduce((a, x) => a + x, 0), wmax = Math.max(goal * 1.3, ...wmin);
  const left = wk.includes(today) ? wk.filter(k => k >= today).length : 0;
  $("#moveWeek").innerHTML = `<div class="card-h"><h2>Activité cette semaine${helpQ("mweek")}</h2><span class="pill ${wtot >= 150 ? "ok" : ""} num">${wtot} / 150 min</span></div>
    <div class="mw" role="img" aria-label="Minutes d'activité par jour : ${wk.map((k, i) => `${"lundi mardi mercredi jeudi vendredi samedi dimanche".split(" ")[i]} ${wmin[i]}`).join(", ")}">${wk.map((k, i) => `<div class="mw-d ${k === today ? "today" : ""} ${k > today ? "future" : ""}">
      <span class="mw-v num">${wmin[i] || (k > today ? "" : "·")}</span><span class="mw-b"><em style="bottom:${goal / wmax * 100}%"></em><i class="${wmin[i] >= goal ? "ok" : ""}" style="height:${wmin[i] / wmax * 100}%"></i></span><span class="wd-l">${"LMMJVSD"[i]}</span></div>`).join("")}</div>
    <div class="bar mini"><i style="width:${Math.min(100, wtot / 1.5)}%;background:var(--move)"></i></div>`;
  MWEEK_TXT = wtot >= 150 ? "Repère de 150 minutes atteint cette semaine 🎉 Tout ce qui vient en plus est du bonus." : `Encore <b>${150 - wtot} min</b> pour le repère de 150 min par semaine${left ? `, soit environ ${Math.ceil((150 - wtot) / left)} min par jour d'ici dimanche` : ""}.`;

  if (S.sessFilter === "gear") S.sessFilter = "all";
  const f = S.sessFilter, fq = S.sessEq || "";
  const byType = x => f === "all" || (f === "short" ? sessSec(x) <= 180 : f === "fav" ? isSessFav(x.id) : x.type === f);
  const eqRow = ["corps", "assise", ...GEAR].map(e => [e, SESSIONS.filter(x => byType(x) && sessHasEq(x, e)).length]).filter(([e, n]) => n || e === fq);
  $("#sessEq").innerHTML = eqRow.map(([e]) => `<button class="chip eqc" data-act="sess-eq" data-eq="${e}" aria-pressed="${fq === e}">${eqIco(e)}${esc(EQ_SHORT[e])}</button>`).join("");
  const shown = SESSIONS.filter(x => byType(x) && sessHasEq(x, fq)).sort((a, b) => isSessFav(b.id) - isSessFav(a.id));
  $("#sessions").innerHTML = (shown.length ? "" : `<p class="muted small">${f === "fav" ? "Pas encore de favori : touche ⭐ sur une mini-séance ou sur le défi du moment." : "Aucune séance."}</p>`) + shown.map(x => `<div class="srow">
      <button class="srow-m" data-act="sess-open" data-id="${x.id}"><span class="srow-i ${x.type}" aria-hidden="true">${x.type === "muscle" ? "💪" : "❤️"}</span>
        <span class="srow-t"><b>${esc(x.name)}</b><span class="muted small">${sessGear(x) ? `<span class="sess-eq">${sessEqs(x).filter(e => GEAR.includes(e)).map(e => `<span title="${esc(EQ_SHORT[e])}" aria-label="${esc(EQ_SHORT[e])}">${eqIco(e)}</span>`).join("")}</span> ` : ""}<span class="num">${Math.max(1, Math.round(sessSec(x) / 60))} min</span> · ${esc(x.target)}</span></span>
        ${isSessFav(x.id) ? `<span class="srow-f" aria-label="Favorite">⭐</span>` : ""}${sessDone(x.id) ? `<span class="srow-ok" aria-label="Fait aujourd'hui">✓${sessDone(x.id) > 1 ? "×" + sessDone(x.id) : ""}</span>` : ""}</button>
      <button class="frow-add srow-go" data-act="start" data-id="${x.id}" aria-label="Lancer ${esc(x.name)}">${SVG('<path d="M8 5.5v13l10.5-6.5z"/>', "ico pl")}</button></div>`).join("");
  $$("#sessFilter .chip").forEach(c => c.setAttribute("aria-pressed", String(c.dataset.f === f)));
  renderExLib();
}


/* ---------- exercise library by equipment + favourite sessions ---------- */
const sessFavs = () => S.settings.sessFav || [];
const isSessFav = id => sessFavs().includes(id);
// equipment: small line icons (24×24, drawn with currentColor), short labels for the tiles
const EQ_SVG = {
  all: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
  corps: '<circle cx="12" cy="4.6" r="2.1"/><path d="M5.5 9.6 12 8.4l6.5 1.2M12 8.4v6M12 14.4 8.6 20.5M12 14.4l3.4 6.1"/>',
  cardio: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/><path d="M7.5 12.5h2.6l1.3-2.4 2 4.4 1.3-2h1.8"/>',
  assise: '<circle cx="10.5" cy="4.3" r="2"/><path d="M10.5 7.2v5.6h5.2v6.7M10.5 9.4l3.6 1.6M5.5 6.5v14M5.5 15.3h7.5M12 15.3v5.2"/>',
  halteres: '<rect x="4.6" y="7" width="3.4" height="10" rx="1.2"/><rect x="16" y="7" width="3.4" height="10" rx="1.2"/><path d="M8 12h8M2.6 10v4M21.4 10v4"/>',
  elastique: '<path d="M2.5 13.5c2.4-5 4.8 3 7.2-1.5s4.8 3 7.2-1.5 2.9 1.5 4.6 1.5"/><path d="M2.5 9.5c2.4-5 4.8 3 7.2-1.5s4.8 3 7.2-1.5 2.9 1.5 4.6 1.5" opacity=".45"/>',
  tube: '<rect x="1.8" y="3.2" width="5.4" height="3.2" rx="1.6"/><rect x="16.8" y="3.2" width="5.4" height="3.2" rx="1.6"/><path d="M4.5 6.4V9c0 11.5 15 11.5 15 0V6.4"/>',
  minib: '<ellipse cx="12" cy="12" rx="9" ry="5"/><ellipse cx="12" cy="12" rx="5.6" ry="2.6"/>',
  kb: '<path d="M8.6 10V7.4a3.4 3.4 0 0 1 6.8 0V10"/><circle cx="12" cy="14.6" r="6"/>',
  sangles: '<path d="M9.5 2.5h5M12 2.5v3.5M12 6 8 15.5M12 6l4 9.5M5.5 15.5h5M13.5 15.5h5"/><path d="M8 15.5v4M16 15.5v4"/>',
};
const EQ_SHORT = { corps: "Sans matériel", cardio: "Cardio", assise: "Assise", halteres: "Haltères", elastique: "Élastique", tube: "Tube", minib: "Mini-bande", kb: "Kettlebell", sangles: "Sangles" };
const GEAR = ["halteres", "elastique", "tube", "minib", "kb", "sangles"];
const eqIco = e => `<svg viewBox="0 0 24 24" aria-hidden="true">${EQ_SVG[e] || EQ_SVG.all}</svg>`;
// after a re-render the tile row starts at the left: bring the selected tile back into view
const eqScroll = sel => { const t = $(sel + ' .eqt-b[aria-pressed="true"]'), r = t?.parentElement; if (r && t.offsetLeft + t.offsetWidth > r.clientWidth) r.scrollLeft = t.offsetLeft - (r.clientWidth - t.offsetWidth) / 2; };
const sessEqs = x => [...new Set(x.steps.map(([k]) => EX[k]?.eq).filter(Boolean))];
const sessGear = x => sessEqs(x).some(e => GEAR.includes(e));
// "Sans matériel" = no equipment at all; any other = the session uses it
const sessHasEq = (x, e) => !e || (e === "corps" ? !sessGear(x) : sessEqs(x).includes(e));
// a row of equipment tiles: icon in a circle, short name under it, count in a corner
const eqTiles = (act, cur, items) => `<div class="eqt" role="group" aria-label="Matériel">${items.map(([e, n]) => `<button class="eqt-b" data-act="${act}" data-eq="${e}" aria-pressed="${cur === e}" title="${esc(e === "all" ? "Tout" : (EQUIP.find(q => q[0] === e) || [, , EQ_SHORT[e]])[2])}">
  <span class="eqt-i">${eqIco(e || "all")}</span><span class="eqt-l">${esc(e === "all" ? "Tout" : EQ_SHORT[e])}</span>${n != null ? `<span class="eqt-n num">${n}</span>` : ""}</button>`).join("")}</div>`;
const favStar = id => `<button class="sess-fav" data-act="sess-fav" data-id="${id}" aria-pressed="${isSessFav(id)}" aria-label="${isSessFav(id) ? "Retirer des favoris" : "Mettre en favori"}">⭐</button>`;
const exLoad = k => EX[k]?.load ? `<span class="ex-load">🎒 ${esc(EX[k].load)}</span>` : "";
const LIBS = { open: null, pick: null };
// exercises of the equipment picked in the Mini-séances tiles: one group per equipment (all of them, folded, when "Tout")
function renderExLib() {
  const el = $("#exLib"); if (!el) return;
  const sel = S.sessEq || "", eqs = sel ? (sel === "corps" ? ["corps", "cardio"] : [sel]) : EQUIP.map(q => q[0]);
  const base = n => n.replace(/, (gauche|droit|côté gauche|côté droit)$/, "");
  const exOf = e => { const seen = new Set(); return Object.entries(EX).filter(([, x]) => { if (x.rest || x.eq !== e || seen.has(base(x.name))) return false; seen.add(base(x.name)); return true; }); };
  const inSess = k => SESSIONS.filter(x => x.steps.some(st => st[0] === k));
  const exItem = ([k, x]) => { const ss = inSess(k);
    return `<details class="exd" ${LIBS.open === k ? "open" : ""} data-k="${k}"><summary><span><b>${esc(base(x.name))}</b><span class="muted small">${esc(x.z || "")}</span></span><span class="chev" aria-hidden="true">▾</span></summary>
        ${exLoad(k)}<p class="small">${esc(x.how)}</p>${x.tip ? `<p class="muted small">💡 ${esc(x.tip)}</p>` : ""}
        <p class="muted small">10 à 15 répétitions lentes, 2 ou 3 séries avec 1 minute de pause${x.eq === "cardio" ? " ; en cardio : 30 secondes d'effort, 15 de récupération" : ""}.</p>
        ${exDo(k)}
        ${ss.length ? `<div class="chips">${ss.map(z => `<button class="chip sm" data-act="sess-open" data-id="${z.id}">▶ ${esc(z.name)}</button>`).join("")}</div>` : ""}</details>`; };
  el.innerHTML = `<details class="fold" data-fold="exlib" ${FOLD.exlib ? "open" : ""}><summary><span><h2>Exercices${sel ? ` · ${esc(EQ_SHORT[sel])}` : ""}${helpQ("exlib")}</h2></span><span class="chev" aria-hidden="true">▾</span></summary>
    ${eqs.length === 1 ? `<div class="exlib">${exOf(eqs[0]).map(exItem).join("")}</div>` : `<div class="exgs">${eqs.map(e => { const l = exOf(e), lab = (EQUIP.find(q => q[0] === e) || [])[2] || EQ_SHORT[e];
      return `<details class="exg" ${sel ? "open" : `data-fold="exg-${e}" ${FOLD["exg-" + e] ? "open" : ""}`}><summary><span class="eqt-i">${eqIco(e)}</span><b>${esc(lab)}</b><span class="eqt-n num">${l.length}</span><span class="chev" aria-hidden="true">▾</span></summary>
        <div class="exlib">${l.map(exItem).join("")}</div></details>`; }).join("")}</div>`}</details>`;
  $$("#exLib .exd").forEach(d => d.addEventListener("toggle", () => { if (d.open) LIBS.open = d.dataset.k; else if (LIBS.open === d.dataset.k) LIBS.open = null; }));
}

/* ---------- meal reminder inside the app: only when the meal is still empty after its time ---------- */
const NUDGE_MEALS = [["pdj", "08:30"], ["dej", "13:30"], ["diner", "20:30"]];
function mealsMissing() {
  if (S.date !== TODAY()) return [];
  const d = day(), now = new Date(), hm = now.getHours() * 60 + now.getMinutes(), t = S.settings.remTimes || {};
  return NUDGE_MEALS.filter(([m, def]) => { const [h, mi] = (t[m] || def).split(":").map(Number);
    return !(S.settings.remOff || {})[m] && hm >= h * 60 + mi && !(d.entries || []).some(e => e.meal === m) && !(d.skip || {})[m]; }).map(x => x[0]);
}
// renfo (mon/wed/fri) and weigh-in (monday): same rule, shown only when not done yet
function otherDue() {
  if (S.date !== TODAY()) return [];
  const d = day(), now = new Date(), hm = now.getHours() * 60 + now.getMinutes(), t = S.settings.remTimes || {}, off = S.settings.remOff || {}, wd = now.getDay();
  const past = (id, def) => { const [h, mi] = (t[id] || def).split(":").map(Number); return hm >= h * 60 + mi; };
  const out = [];
  if (!off.renfo && [1, 3, 5].includes(wd) && past("renfo", "18:30") && !renfoOk(d) && !(d.skip || {}).renfo) out.push("renfo");
  if (!off.pesee && wd === 1 && past("pesee", "08:00") && !S.measures["m" + TODAY().replace(/-/g, "")]?.poids && !(d.skip || {}).pesee) out.push("pesee");
  return out;
}
function renderMealNudge() {
  const el = $("#mealNudge"); if (!el) return;
  const other = otherDue(); el.hidden = !other.length; if (el.hidden) return;
  { const k = other[0], R = k === "renfo";
    el.innerHTML = `<div class="nudge-r"><span class="nudge-i" aria-hidden="true">${R ? "💪" : "⚖️"}</span><span><b>${R ? "Ta mini-séance renfo du jour" : "C'est la pesée du lundi"}</b><span class="muted small">${R ? "10 minutes suffisent" : "Le matin, avant de manger"}</span></span></div>
    <div class="row" style="gap:8px"><button class="btn primary sm" data-act="nudge-go" data-k="${k}">${R ? "Aller aux Activités" : "Me peser"}</button><button class="btn sm" data-act="nudge-skip" data-meal="${k}">Pas aujourd'hui</button></div>`;
    return; }

}
setInterval(() => { if (!document.hidden) { renderMealNudge(); renderMeals(); } }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderMealNudge(); renderMeals(); } });

/* ---------- session detail ---------- */
function openSession(id) {
  const s = SESSIONS.find(x => x.id === id); if (!s) return;
  const keys = exKeys(s), R = sessRounds(s), rSec = R.steps.reduce((a, x) => a + x[1], 0);
  const flow = `${R.n > 1 ? `<div class="prog-h"><span class="prog-tours num">↻ ${R.n} tours</span><span class="muted small num">${secTxt(rSec)} par tour</span></div>` : ""}
    <ol class="prog">${R.steps.map(([k, sec]) => isRest(k) ? `<li class="prog-r"><span class="num">pause ${secTxt(sec)}</span></li>`
      : `<li class="prog-x"><span class="exn">${keys.indexOf(k) + 1}</span><span>${esc(EX[k].name)}</span><b class="num">${secTxt(sec)}</b></li>`).join("")}</ol>`;
  openModal(sheet(s.name, `
    <div class="meta"><span class="tag ${s.type}">${s.type === "muscle" ? "renfo" : "cardio"}</span><span class="tag num">${Math.max(1, Math.round(sessSec(s) / 60))} min</span></div>
    <p><b>${esc(s.target)}</b> · <span class="muted">${esc(s.when)}</span></p>
    ${flow}
    <p class="muted small">Pendant chaque exercice, fais autant de répétitions que tu peux <b>lentement et proprement</b>, en général 10 à 15. Le minuteur bipe à chaque changement.</p>
    <div class="exlist">${keys.map((k, i) => `<div class="ex"><span class="exn">${i + 1}</span><div><b>${esc(EX[k].name)}</b>${exLoad(k)}<p class="small">${esc(EX[k].how)}</p>${EX[k].tip ? `<p class="muted small">💡 ${esc(EX[k].tip)}</p>` : ""}</div></div>`).join("")}</div>
    <div class="actions"><button class="btn primary" data-act="start" data-id="${s.id}">Lancer le minuteur</button>${doneBtn(s.id)}<button class="btn ghost" data-act="sess-fav" data-id="${s.id}">${isSessFav(s.id) ? "⭐ En favori" : "⭐ Favori"}</button></div>`));
}

/* ---------- log / edit an activity ---------- */
let LG = null, curMinDefault = -1;
const curAct = () => ACTS.find(x => x.id === LG?.actId) || ACTS.find(x => x.id === "autre");
function autoKcal() { const ac = curAct(); return actKcal(ac.met[LG.intensity], LG.min || 0); }
function openLog(existing, preset) {
  const base = existing || preset;
  LG = base ? { id: existing?.id || null, actId: base.actId && ACTS.some(x => x.id === base.actId) ? base.actId : "autre", detail: base.detail || (base.actId && ACTS.some(x => x.id === base.actId) ? "" : base.name), min: base.min, intensity: base.intensity ?? 1, kcal: base.kcal, kcalMode: existing ? (base.kcalMode || "manual") : (base.kcalMode === "auto" ? "auto" : "manual"), renfo: isRenfo(base), comment: "" }
    : { id: null, actId: "marche", detail: "", min: 30, intensity: 1, kcal: 0, kcalMode: "auto", renfo: false, comment: "" };
  LG.aquaOpen = false; LG.fav = false; LG.fromWatch = existing?.src === "watch"; LG.worn = existing ? !!existing.worn : wornDefault();
  curMinDefault = existing ? -1 : LG.min;
  if (LG.kcalMode === "auto") LG.kcal = autoKcal();
  openModal(sheet(existing ? "Modifier l'activité" : "Enregistrer une activité", `<div id="logBody" class="logbody"></div>`), () => { LG = null; });
  renderLog();
}
function renderLog() {
  const el = $("#logBody"); if (!el || !LG) return;
  const anyFav = favs().length || sessFavs().length; LG.recents ||= LG.id ? [] : habitActs();
  el.innerHTML = `
    ${!LG.id && (anyFav || LG.recents.length) ? `<div class="lg-favs">
      ${anyFav ? `<div class="card-h"><b>⭐ Favoris${helpQ("favs")}</b>${favs().length ? `<button class="icobtn" data-act="fav-manage" aria-label="Gérer les favoris" title="Gérer les favoris">${GEAR_SVG}</button>` : ""}</div>
      <div class="chips">${SESSIONS.filter(x => isSessFav(x.id)).map(x => `<button class="chip fav" data-act="sess-open" data-id="${x.id}">▶ ${esc(x.name)} · ${Math.max(1, Math.round(sessSec(x) / 60))} min</button>`).join("")}${favs().map(f => `<button class="chip fav" data-act="fav-log" data-id="${f.id}">${actIcon(f)} ${esc(favLabel(f))} · ${f.min} min</button>`).join("")}</div>` : ""}
      ${LG.recents.length ? `<b class="small">🕘 Comme d'habitude</b><div class="chips">${LG.recents.map((f, i) => `<button class="chip" data-act="recent-log" data-i="${i}">${actIcon(f)} ${esc(favLabel(f))} · ${f.min} min</button>`).join("")}</div>` : ""}</div>` : ""}
    <div class="tiles">${ACTS.filter(a => !a.group).map(a => `<button class="tile" data-act="lg-type" data-id="${a.id}" aria-pressed="${a.id === LG.actId}"><span class="ti">${a.icon}</span><span>${esc(a.name)}</span></button>`).join("")}
      <button class="tile" data-act="lg-aqua" aria-pressed="${!!curAct().group}" aria-expanded="${!!LG.aquaOpen}"><span class="ti">🏊‍♀️</span><span>${curAct().group ? `Aquatonic · <b>${esc(curAct().name)}</b>` : "Cours à l'Aquatonic"}</span><span class="tchev">${LG.aquaOpen ? "▲" : "▼"}</span></button></div>
    ${curAct().group && !LG.aquaOpen ? `<p class="small aqsum"><b>${esc(curAct().name)}</b> · ${esc(curAct().desc)} <span class="tag ${curAct().renfo ? "muscle" : "cardio"}">${curAct().renfo ? "renfo" : "cardio"}</span> <button class="linkbtn" data-act="lg-aqua">Changer de cours</button></p>` : ""}
    ${curAct().group && LG.aquaOpen ? `<div class="aqbox">
      <b>Quel cours ?</b>
      <span class="label">Dans l'eau</span><div class="chips">${ACTS.filter(a => a.sub === "eau").map(a => `<button class="chip" data-act="lg-type" data-id="${a.id}" aria-pressed="${a.id === LG.actId}">${a.icon} ${esc(a.name)}</button>`).join("")}</div>
      <span class="label">En salle</span><div class="chips">${ACTS.filter(a => a.sub === "salle").map(a => `<button class="chip" data-act="lg-type" data-id="${a.id}" aria-pressed="${a.id === LG.actId}">${a.icon} ${esc(a.name)}</button>`).join("")}</div>
      <p class="small"><b>${esc(curAct().name)}</b> · ${esc(curAct().desc)} <span class="tag ${curAct().renfo ? "muscle" : "cardio"}">${curAct().renfo ? "renfo" : "cardio"}</span></p>
    </div>` : ""}
    ${!LG.detailOpen && !LG.detail ? `<button class="linkbtn lg-more" data-act="lg-detail">＋ Précision</button>` : `<div class="field"><label for="lgDetail">Précision</label><input type="text" id="lgDetail" value="${esc(LG.detail)}" placeholder="${curAct().group ? "Ex. version abdos-fessiers, nouveau prof" : LG.actId === "autre" ? "Ex. randonnée, jardinage, badminton…" : "Ex. avec résistance 5, en forêt…"}"></div>`}
    <div class="field"><label for="lgMin">Durée (minutes)</label>
      <div class="row"><div class="chips">${[15, 30, 45, 60].map(m => `<button class="chip num" data-act="lg-min" data-min="${m}" aria-pressed="${LG.min === m}">${m}</button>`).join("")}</div>
      <input type="number" id="lgMin" value="${LG.min}" min="1" max="600" inputmode="numeric" style="flex:0 1 90px"></div></div>
    <div class="field"><label>Intensité</label><div class="seg">${(ACTS.find(a => a.id === LG.actId)?.hint || INTENSITY).map(([l, h], i) => `<button data-act="lg-int" data-i="${i}" aria-pressed="${LG.intensity === i}"><b>${l}</b><span>${h}</span></button>`).join("")}</div></div>
    <div class="kbox">
      <div class="field"><label for="lgK">Calories dépensées</label><input type="number" id="lgK" value="${LG.kcal}" min="0" inputmode="numeric"></div>
      <span class="muted small" id="lgKsrc">${LG.kcalMode === "auto" ? `Calcul automatique${helpQ("actk")}` : LG.kcalMode === "watch" ? `Mesuré par ta montre ⌚${helpQ("watchk")}` : LG.kcalMode === "claude" ? "Estimation de Claude." : "Chiffre saisi par toi."}${LG.kcalMode !== "auto" ? ` <button class="linkbtn" data-act="lg-auto">Revenir au calcul auto (${autoKcal()} kcal)</button>` : ""}</span>
      <button class="btn soft sm" data-act="lg-claude">Demander à Claude</button>
      ${LG.comment ? `<p class="note">${esc(LG.comment)}</p>` : ""}
    </div>
    ${watchOn() && !LG.fromWatch ? `<div class="row pf-sport"><label class="switch"><input type="checkbox" id="lgWorn" ${LG.worn ? "checked" : ""}><span>⌚ Montre au poignet</span></label>${helpQ("worn")}</div>` : ""}
    <label class="switch"><input type="checkbox" id="lgRenfo" ${LG.renfo ? "checked" : ""}><span>Compte comme renforcement musculaire</span></label>
    <label class="switch"><input type="checkbox" id="lgFav" ${LG.fav ? "checked" : ""}><span>⭐ Favori</span></label>
    <div class="actions"><button class="btn primary" data-act="lg-save">${LG.id ? "Enregistrer" : "Ajouter à ma journée"}</button>${LG.id ? `<button class="btn ghost danger" data-act="lg-del">Supprimer</button>` : ""}</div>`;
  const dt = $("#lgDetail"); if (dt) dt.oninput = e => { LG.detail = e.target.value; };
  $("#lgMin").oninput = e => { LG.min = Math.max(0, r0(num(e.target.value))); $$("[data-act=lg-min]").forEach(c => c.setAttribute("aria-pressed", String(num(c.dataset.min) === LG.min))); if (LG.kcalMode === "auto") { LG.kcal = autoKcal(); $("#lgK").value = LG.kcal; } };
  $("#lgK").oninput = e => { LG.kcal = Math.max(0, r0(num(e.target.value))); if (LG.kcalMode !== "manual") { LG.kcalMode = "manual"; $("#lgKsrc").textContent = "Chiffre saisi par toi."; } };
  $("#lgRenfo").onchange = e => { LG.renfo = e.target.checked; };
  const wn = $("#lgWorn"); if (wn) wn.onchange = e => { LG.worn = e.target.checked; };
  $("#lgFav").onchange = e => { LG.fav = e.target.checked; };
}
function logChange(fn) { fn(); if (LG.kcalMode === "auto") LG.kcal = autoKcal(); renderLog(); }
async function askActKcal(btn) {
  const ac = ACTS.find(x => x.id === LG.actId);
  btn.disabled = true; btn.textContent = "Claude réfléchit…";
  try {
    const r = await (await AI()).estimateActivity(S.settings.apiKey, { activity: ac.group ? `${ac.name} (cours collectif ${ac.sub === "eau" ? "en piscine" : "en salle"} à l'Aquatonic : ${ac.desc})` : ac.name, detail: LG.detail, minutes: LG.min, intensity: INTENSITY[LG.intensity][0], weight: S.settings.weight });
    LG.kcal = r0(r.kcal); LG.kcalMode = "claude"; LG.comment = r.comment;
  } catch (e) { LG.comment = await aiMessage(e); }
  renderLog();
}
function saveLog() {
  if (!LG.min) { $("#lgMin").focus(); return; }
  const ac = ACTS.find(x => x.id === LG.actId), old = LG.id ? day().acts.find(x => x.id === LG.id) : null;
  const wf = old?.src === "watch" ? { src: "watch", wid: old.wid, start: old.start } : {};
  const rec = { id: LG.id || uid(), ...wf, actId: LG.actId, name: wf.src && old.actId === LG.actId ? old.name : ac.name, detail: LG.detail.trim().slice(0, 80), min: LG.min, intensity: LG.intensity, kcal: r0(LG.kcal), kcalMode: LG.kcalMode, renfo: LG.renfo, type: LG.renfo ? "muscle" : "cardio" };
  if (!wf.src && watchOn() && LG.worn) rec.worn = true; // the watch already counts these calories
  const dd = ensureDay(), i = dd.acts.findIndex(x => x.id === rec.id);
  if (i >= 0) dd.acts[i] = rec; else dd.acts.push(rec);
  const k = favKey(LG), has = favs().some(f => favKey(f) === k);
  if (LG.fav && !has) S.settings.favActs = [...favs(), favFromLG()];
  saveDay(); closeModal(); renderAll();
  if (i >= 0 || !warnWatchDup(dd, rec)) toast(i >= 0 ? "Activité modifiée" : `${rec.detail || rec.name} · ${rec.min} min noté`);
}

/* ---------- render: history (Semaine tab) ---------- */

// One day's results against its goals.
function dayStats(k) {
  const d = day(k), t = totals(d), tg = targets(d), goal = S.settings.moveGoal || 30;
  const mins = d.acts.reduce((a, x) => a + x.min, 0), logged = d.entries.length > 0;
  const kr = tg.kcal ? t.kcal / tg.kcal : 0;
  return {
    k, d, t, tg, mins, goal, logged, renfo: renfoOk(d),
    kOk: logged && kr <= 1.08, over: logged && kr > 1.08,
    pOk: logged && t.p >= tg.p * 0.8, mOk: mins >= goal, fv: t.fv, fvGoal: S.settings.fvGoal || 5, fvOk: t.fv >= (S.settings.fvGoal || 5),
    kr, pr: tg.p ? Math.min(1, t.p / tg.p) : 0, mr: Math.min(1, mins / goal),
  };
}
const perfect = st => st.kOk && st.pOk && st.mOk;
// gold star with rounded points, its box centred (the path is shifted down so the star looks centred, not its tip)
const STAR_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.32 14.53 9.44 21.13 9.95 16.09 14.25 17.64 20.68 12 17.22 6.36 20.68 7.91 14.25 2.87 9.95 9.47 9.44Z" fill="#FFC531" stroke="#F0A500" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
// Three concentric rings: calories (outer), protein, movement (inner).
function rings(st, size, future) {
  const R = [[44, st.kr, "var(--accent)"], [33, st.pr, "var(--prot)"], [22, st.mr, "var(--move)"]];
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${R.map(([r, v, c]) => {
    const C = 2 * Math.PI * r;
    return `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${c}" stroke-opacity="${future ? 0.06 : 0.16}" stroke-width="9"/>${r === 44 ? kcalArcs(50, 44, 9, v) : v > 0 ? `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(1, v))}" transform="rotate(-90 50 50)"/>` : ""}`;
  }).join("")}</svg>`;
}
const H = { mode: "week", anchor: null };
const DT = { mode: "week" }; // period of the charts in Historique → Détails
function periodKeys(anchor) {
  const a = anchor || H.anchor || TODAY();
  if (H.mode === "week") return weekKeys(a);
  if (H.mode === "quarter") { const end = weekKeys(a)[6]; return Array.from({ length: 91 }, (_, i) => addDays(end, i - 90)); }
  const d = dateOf(a), first = new Date(d.getFullYear(), d.getMonth(), 1), n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => keyOf(new Date(first.getFullYear(), first.getMonth(), i + 1)));
}
function shiftPeriod(dir) { H.anchor = shiftKey(dir); renderWeek(); }
function streak() {
  let k = TODAY(), n = 0;
  if (!day(k).entries.length) k = addDays(k, -1);
  while (day(k).entries.length) { n++; k = addDays(k, -1); }
  return n;
}
// Score of a period: daily goals reached over finished days. Today is still going on, so it only adds
// the goals already reached (a bonus, never a penalty).
function periodScore(sts, today) {
  const fvOn = S.settings.fvShow !== false, days = sts.filter(s => s.k < today), now = sts.find(s => s.k === today);
  const reached = s => [s.kOk, s.pOk, s.mOk, fvOn && s.fvOk].filter(Boolean).length;
  const per = { k: 0, p: 0, m: 0, fv: 0 };
  for (const s of days) { if (s.kOk) per.k++; if (s.pOk) per.p++; if (s.mOk) per.m++; if (fvOn && s.fvOk) per.fv++; }
  const bonus = now ? reached(now) : 0, goals = fvOn ? 4 : 3;
  const of = days.length * goals + bonus, ok = per.k + per.p + per.m + per.fv + bonus;
  return { n: days.length + (bonus ? 1 : 0), past: days.length, of, ok, pct: of ? ok / of * 100 : 0, per };
}
const shiftKey = dir => { const a = dateOf(H.anchor || TODAY()); if (H.mode === "week") a.setDate(a.getDate() + 7 * dir); else if (H.mode === "quarter") a.setDate(a.getDate() + 91 * dir); else { a.setDate(1); a.setMonth(a.getMonth() + dir); } return keyOf(a); };
// "▲ 3 objectifs de plus que la semaine d'avant"
const goalDiff = (d, prevName) => d > 0 ? `▲ ${d} objectif${d > 1 ? "s" : ""} de plus que ${prevName}` : d < 0 ? `▼ ${-d} objectif${d < -1 ? "s" : ""} de moins que ${prevName}` : `= autant d'objectifs que ${prevName}`;
const cheer = p => p >= 85 ? "Exceptionnel ! 🎉" : p >= 70 ? "Très belle période 💪" : p >= 50 ? "Sur la bonne voie 👍" : p >= 30 ? "Ça se construit 🌱" : "Chaque jour compte 🌱";
function insight(sc, when) {
  const fvOn = S.settings.fvShow !== false, L = { k: "les calories", p: "les protéines", m: "le mouvement", fv: "les fruits et légumes" };
  const keys = ["k", "p", "m", ...(fvOn ? ["fv"] : [])].sort((a, b) => sc.per[b] - sc.per[a]);
  const top = keys[0], low = keys.at(-1);
  if (!sc.past) return `Premiers objectifs atteints aujourd'hui. Continue !`;
  if (sc.per[low] === sc.past) return `Tous tes objectifs atteints chaque jour. Garde ce rythme !`;
  return `Ton point fort : ${L[top]} (${sc.per[top]}/${sc.past} jours). À travailler${when ? " " + when : ""} : ${L[low]} (${sc.per[low]}/${sc.past}).`;
}
function scoreRing(pct, n) {
  const r = 40, C = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct));
  return `<svg viewBox="0 0 100 100" width="92" height="92" role="img" aria-label="${n ? Math.round(v) + " % des objectifs atteints" : "Pas de score"}">
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--accent)" stroke-opacity=".15" stroke-width="10"/>
    ${n && v > 0 ? `<circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - v / 100)}" transform="rotate(-90 50 50)"/>` : ""}
    <text x="50" y="56" text-anchor="middle" font-size="22" font-weight="800" fill="var(--ink)" font-family="var(--display)">${n ? Math.round(v) + "%" : "–"}</text></svg>`;
}
/* ---------- vitamins and minerals: average per finished day noted, from the foods' names (reference table)
   or the Open Food Facts values of a scanned product ---------- */
function microDays(sts, per) {
  const base = baseFoods(true), byId = new Map(base.filter(f => f.mi).map(f => [f.id, f.mi])), byName = new Map(base.filter(f => f.mi).map(f => [lc(f.name), f.mi]));
  const per100 = (name, mi) => { const r = microRef(name); return mi ? { ...(r || {}), ...mi } : r; };
  const sum = Object.fromEntries(MICRO.map(([k]) => [k, 0]));
  let kcal = 0, known = 0;
  const src = new Map(); // ingredient (grouped by name) → amount of each nutrient over the period
  const plants = new Map(), ferm = new Map(); let fdays = 0, fday = false; // plant → its weight (1, ¼ for herbs and spices) ; fermented food → days
  const seen = (name, grams) => {
    if (!(grams > 0) && grams !== null) return;
    for (const p of plantsOf(name)) if (!plants.has(p.key)) plants.set(p.key, p.q);
    if (isFermented(name)) { fday = true; const key = lc(name).trim(), r = ferm.get(key) || ferm.set(key, { name, days: new Set() }).get(key); r.days.add(cur); }
  };
  let cur = "";
  const add = (v, grams, kc, name) => { seen(name, grams || null); kcal += kc; if (!v || !(grams > 0)) return; known += kc;
    const key = lc(name || "").trim(), row = src.get(key) || src.set(key, { name: name || "?", v: {} }).get(key);
    for (const [k] of MICRO) { const x = num(v[k]) * grams / 100; sum[k] += x; row.v[k] = (row.v[k] || 0) + x; } };
  for (const s of sts) { cur = s.k; fday = false; for (const e of s.d.entries || []) {
    const q = num(e.qty, 1), dsh = dishOfEntry(e);
    if (dsh?.ings?.length) {
      const k = q / Math.max(1, num(dsh.serv, 1));
      for (const it of dsh.ings) add(per100(it.name, byId.get(it.src)), it.unit === "g" ? num(it.amount) * k : 0, ingVals(it).kcal * k, it.name);
    } else { const a = entryAmount(e); add(per100(e.name, e.mi || byName.get(lc(e.name))), a ? a.g0 * q : 0, num(e.kcal) * q, e.name); }
  } if (fday) fdays++; }
  const n = per || sts.length || 1;
  const top = k => [...src.values()].filter(r => r.v[k] > 0).sort((a, b) => b.v[k] - a.v[k]).map(r => ({ name: r.name, v: r.v[k] / n, pct: sum[k] ? r.v[k] / sum[k] : 0 }));
  return { avg: Object.fromEntries(MICRO.map(([k]) => [k, sum[k] / n])), top, cover: kcal ? known / kcal : 0, n: sts.length,
    plants: [...plants].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), div: [...plants.values()].reduce((a, q) => a + q, 0),
    fdays, ferm: [...ferm.values()].map(r => ({ name: r.name, days: r.days.size })).sort((a, b) => b.days - a.days) };
}
// foods to fill a low nutrient: real good sources, for one normal portion. Only the app's plain foods at their usual
// portion (meat-free or tuna / trout / mackerel): your own list also holds dishes and brands. A food must be rich for
// its calories, not just eaten in bulk; foods eaten in the last 60 days get a small bonus, so they win when two are
// about as rich.
const NOT_MY_DIET = /poulet|dinde|boeuf|bœuf|porc|jambon|lardon|bacon|saucisse|veau|agneau|canard|steak(?!.*v[ée]g[ée]tal)|merguez|chorizo|salami|saumon|cabillaud|colin|merlu|lieu|sardine|hareng|anchois|huitre|huître|calamar|dorade|daurade|crevette|gambas|moule|surimi|poisson blanc|oeufs? (durs?|poch|coque|mollet)|œufs? (durs?|poch|coque|mollet)/i;
// food family of a name: "Filets maquereaux moutarde" and "Maquereau en conserve" are both "maquereau"
const FAM_SKIP = new Set("puree filet pave tranche morceau dos longe conserve boite bocal de du des la le les en au aux a l d".split(" "));
const POTATO = /pommes? de terre|patate(?! douce)|^\s*pur[ée]e\s*(\(|$)|\bfrites?\b|gnocchi/; // one family, and not "pomme"
function famKey(name) {
  if (POTATO.test(lc(name))) return "pomme de terre";
  if (/lentille/i.test(name)) return "lentille"; // dahl, pasta made of lentils… bring the same food
  if (/pois chiche|houmous/i.test(name)) return "pois chiche";
  if (/haricots? verts?/i.test(name)) return "haricot vert"; // not the same food as red or white beans
  const ws = lc(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*\(.*?\)/g, "").replace(/\s*·.*$/, "").split(/[^a-z0-9]+/).filter(Boolean)
    .map(w => w.length > 3 ? w.replace(/(eaux|aux)$/, m => m === "eaux" ? "eau" : "al").replace(/[sx]$/, "") : w);
  return ws.find(w => !FAM_SKIP.has(w)) || ws[0] || "";
}
// suggestions name one plain food: no recipe, sauce or snack, and no vague name ("soupe de légumes": which ones?)
const NOT_PLAIN = /p[âa]te (à|a|bris|feuillet|sabl)|p[âa]tes aux|dahl|soupe|l[ée]gumes|crudit|po[êe]l[ée]e|ratatouille|vinaigrette|fruits rouges|graines germ|herbes|galette|pur[ée]e de pommes|frites|gnocchi|crozets|omelette|brouill|houmous|pesto|coulis|ketchup|mayo|moutarde|sauce|bouillon|muesli|granola|c[ée]r[ée]ales \(|barre|petits-beurre|brioche|chips|croissant|pain au (chocolat|lait)|chapelure|wrap|farine|poudre|f[ée]cule|whey|poulain|[ée]pices|surimi|soda|\bvin\b|bi[èe]re|confiture|raclette|mascarpone|^jus /i;
// a fruit counted by the piece has its weight in its portion only: "1 kiwi (75 g)"
const plainFoods = () => baseFoods().map(f => num(f.grams) > 0 ? f : { ...f, grams: entryAmount(f)?.g0 || 0 }).filter(f => !f.custom && f.grams > 0 && !NOT_MY_DIET.test(f.name) && !NOT_PLAIN.test(f.name));
function fixFoods(k, ref, skip) {
  const today = TODAY(), from = addDays(today, -60), fams = new Set();
  for (const [dk, d] of Object.entries(S.days)) { if (dk < from || dk > today) continue;
    for (const e of d.entries || []) { const ings = dishOfEntry(e)?.ings;
      for (const x of ings?.length ? ings : [e]) if (x.name) fams.add(famKey(x.name)); } }
  const min = ref * .08;
  const app = plainFoods().map(f => ({ name: f.name, g: num(f.grams), c: num(f.kcal) / num(f.grams), v: microVal(f.name, k) * num(f.grams) / 100 }));
  const out = [], w1 = new Set();
  // shown name: no "(…)" nor " · brand"
  // fruits and vegetables out of season come after every other food
  const mo = dateOf(today).getMonth() + 1, fv = n => SEASON.filter(x => lc(n).includes(lc(x.n).replace(/s$/, ""))), off = n => { const l = fv(n); return l.length > 0 && !l.some(x => x.m.includes(mo)); };
  // rich = at least 4 % of the daily goal in 100 kcal (a food as poor as pasta or crozets doesn't pass)
  const sc = x => x.v * (fams.has(famKey(x.name)) ? 1.25 : 1);
  const rich = x => x.v / Math.max(1, x.c * x.g) * 100 >= ref * .04;
  for (const x of app.filter(x => x.v >= min && rich(x)).sort((a, b) => off(a.name) - off(b.name) || sc(b) - sc(a))) { const n = x.name.replace(/\s*\(.*?\)/g, "").replace(/\s*·.*$/, "").trim(), w = famKey(n);
    if (!n || w1.has(w) || skip?.has(w)) continue; w1.add(w); out.push({ n: n[0].toLowerCase() + n.slice(1), raw: x.name, g: x.g }); if (out.length === 3) break; }
  return out;
}
// app foods that bring a plant not eaten this week, rarely eaten ones included; one plant per food first,
// then in season, then those that also fill another low nutrient; the order turns with the day
function divFoods(newPlant, lows, today) {
  const mo = dateOf(today).getMonth() + 1, seed = [...today].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7);
  const inSeason = n => SEASON.some(x => x.m.includes(mo) && lc(n).includes(lc(x.n).replace(/s$/, "")));
  const offSeason = n => SEASON.some(x => lc(n).includes(lc(x.n).replace(/s$/, ""))) && !inSeason(n);
  const sc = plainFoods().filter(f => newPlant(f.name)).map((f, i) => {
    const helps = lows.filter(r => microVal(f.name, r.k) * num(f.grams) / 100 >= MICRO.find(x => x[0] === r.k)[3] * .15).length;
    return { f, s: (plantsOf(f.name).length === 1 ? 4 : 0) + (inSeason(f.name) ? 2 : offSeason(f.name) ? -8 : 0) + helps * 1.5 + ((seed + i * 2654435761) >>> 0) % 100 / 50 };
  }).sort((a, b) => b.s - a.s);
  const out = [], w1 = new Set();
  for (const { f } of sc) { const n = f.name.replace(/\s*\(.*?\)/g, "").replace(/\s*·.*$/, "").trim(), w = famKey(n);
    if (!n || w1.has(w)) continue; w1.add(w); out.push({ n: n[0].toLowerCase() + n.slice(1), raw: f.name, g: num(f.grams) }); if (out.length === 3) break; }
  return out;
}
const VIT = { k: null, last: null, all: false, more: false };
// always the 7 finished days before today, whatever period the history shows
const DIV_GOAL = 30;
// shown order: by family, the same every week
const VIT_GROUPS = [["Vitamines", ["vc", "d", "b9", "b12"]], ["Minéraux", ["fe", "ca", "mg", "zn", "k", "iode", "sel"]], ["Autres", ["fib", "o3", "poly", "div", "ferm"]]];
function renderMicro() {
  const el = $("#histMicro"); if (!el) return;
  const today = TODAY(), keys = Array.from({ length: 7 }, (_, i) => addDays(today, i - 7));
  const days = keys.map(k => ({ k, d: day(k) })).filter(s => s.d.entries.length);
  const td = { k: today, d: day(today) }, hasTd = td.d.entries.length > 0;
  if (!days.length && !hasTd) { el.hidden = true; return; }
  // m: the 7 finished days; mt: the same plus what is noted today, still per finished day (a half-noted day lowers nothing)
  const m = microDays(days), mt = hasTd ? microDays([...days, td], Math.max(1, days.length)) : m, fmt = (v, u) => (u === "g" ? fr(r1(v)) : v >= 100 ? nf(v) : fr(r1(v))) + " " + u, open = !!S.settings.vitOpen;
  const dm = k => dateOf(k).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }), span = `${dm(keys[0])} – ${dm(keys[6])}`;
  const cls = (pct, max) => max === "max" ? (pct > 100 ? "warn" : "ok") : pct >= 100 ? "ok" : pct >= 70 ? "mid" : "low";
  const rows = MICRO.map(([k, label, u, ref, icon, max]) => { const v = mt.avg[k], pct = v / ref * 100; return { k, label, icon, pct, base: m.avg[k] / ref * 100, ok: max === "max" ? pct <= 100 : pct >= 100, cls: cls(pct, max), val: `${fmt(v, u)} / ${max === "max" ? "max " : max === "rep" ? "repère " : ""}${fmt(ref, u)}` }; });
  const dv = mt.div / DIV_GOAL * 100, fp = m.fdays / Math.max(1, m.n) * 100;
  rows.push({ k: "div", label: "Diversité végétale", icon: "🌈", pct: dv, base: m.div / DIV_GOAL * 100, ok: dv >= 100, cls: cls(dv), val: `${fr(r1(mt.div))} plante${mt.div >= 2 ? "s" : ""} / ${DIV_GOAL}` },
    { k: "ferm", label: "Aliments fermentés", icon: "🫙", pct: fp, base: fp, ok: fp >= 100, cls: cls(fp), val: `${m.fdays} jour${m.fdays > 1 ? "s" : ""} / ${m.n}` });
  // foods noted today (and their dishes' ingredients): no longer suggested
  const tdFams = new Set(); for (const e of td.d.entries) { tdFams.add(famKey(e.name || "")); for (const it of dishOfEntry(e)?.ings || []) tdFams.add(famKey(it.name || "")); }
  const nOk = rows.filter(r => r.ok).length;
  // the nutrients well below their reference (not salt), lowest first, with foods to fill them
  const lows = rows.filter(r => MICRO.some(x => x[0] === r.k && x[5] !== "max") && r.pct < 70).sort((a, b) => a.pct - b.pct)
    .map(r => ({ ...r, fix: fixFoods(r.k, MICRO.find(x => x[0] === r.k)[3], tdFams) })).filter(r => r.fix.length);
  // plant diversity: new plants for the week, even ones rarely eaten (in season and helping another low nutrient first)
  const eaten = new Set(mt.plants.map(p => p[0])), newPlant = name => plantsOf(name).some(p => p.q === 1 && !eaten.has(p.key));
  if (dv < 70) { const fix = divFoods(newPlant, lows, today); if (fix.length) { lows.push({ ...rows.find(r => r.k === "div"), fix }); lows.sort((a, b) => a.pct - b.pct); } }
  const refOf = k => MICRO.find(x => x[0] === k)?.[3];
  // one line per food, with every low nutrient it helps (a food suggested for one may fill another too)
  // the 4 lowest only; each one gets at least its best food, then the foods that help the most of them
  const lows4 = lows.slice(0, 4), tips = new Map();
  for (const r of lows4) for (const f of r.fix) { const key = famKey(f.n); if (!tips.has(key)) tips.set(key, { ...f, ks: [] }); }
  for (const t of tips.values()) for (const r of lows4) { const ref = refOf(r.k);
    if (r.fix.some(f => famKey(f.n) === famKey(t.n)) || (r.k === "div" ? newPlant(t.raw) : microVal(t.raw, r.k) * num(t.g) / 100 >= ref * .15)) t.ks.push(r.k); }
  const tipList = [];
  for (const r of lows4) if (!tipList.some(t => t.ks.includes(r.k))) { const t = tips.get(famKey(r.fix[0].n)); if (t) tipList.push(t); }
  for (const t of [...tips.values()].sort((a, b) => b.ks.length - a.ks.length)) { if (tipList.length >= 4) break; if (!tipList.includes(t)) tipList.push(t); }
  const short = l => l.replace(/^Vitamine /, "vit. ").replace(/^[A-ZÉ]/, c => c.toLowerCase());
  const lowOf = k => lows.find(r => r.k === k);
  // plant diversity: a few new plants for the week
  const divLine = () => { const f = lowOf("div")?.fix || divFoods(newPlant, lows, today); return f.length ? `<p class="vit-fix">💡 <b>Pour en avoir plus</b> : ${f.map(x => esc(x.n)).join(", ")}</p>` : ""; };
  // a touched nutrient (not salt, a max) lists its best foods, most concentrated first, with what a usual portion brings
  const srcList = (k, u) => { const all = SOURCES[k]; if (!all) return ""; const top = VIT.more ? all : all.slice(0, 10), ref = refOf(k);
    return `<div class="vit-fix"><p class="vit-fix-h">💡 <b>Pour en avoir plus</b></p><ol class="vit-top">${top.map(x => `<li><span>${esc(x.n)}</span><b class="num">${fmt(x.v, u)}<small> / 100 ${x.u}</small></b><span class="vit-por num">${fr(x.q)} ${x.u} = ${Math.round(x.v * x.q / ref)} % du jour</span></li>`).join("")}</ol>${all.length > top.length ? `<div class="vit-more"><button data-act="vit-more">Voir plus (${all.length - top.length})</button></div>` : ""}</div>`; };
  const detail = k => {
    if (k === "div") return (mt.plants.length ? `<p class="vit-pl">${mt.plants.map(([n, q]) => `<span class="vit-chip${q < 1 ? " q" : ""}">${esc(n)}</span>`).join("")}</p>` : `<p class="muted small">Aucune plante reconnue</p>`) + divLine();
    if (k === "ferm") return `<ol class="vit-src">${m.ferm.length ? m.ferm.map(t => `<li><div class="vit-sl"><span>${esc(t.name)}</span><span class="muted small num">${t.days} jour${t.days > 1 ? "s" : ""}</span></div></li>`).join("") : `<li class="muted small">Aucun aliment fermenté noté</li>`}</ol>`;
    const u = MICRO.find(x => x[0] === k)[2], all = mt.top(k), top = VIT.all ? all : all.slice(0, 15);
    return `<ol class="vit-src">${top.length ? top.map(t => `<li><div class="vit-sl"><span>${esc(t.name)}</span><span class="muted small num">${fmt(t.v, u)}/j · ${Math.round(t.pct * 100)} %</span></div></li>`).join("") : `<li class="muted small">Aucune source reconnue</li>`}${all.length > top.length ? `<li class="vit-more"><button data-act="vit-all">Voir les ${all.length - top.length} autres</button></li>` : ""}</ol>` + srcList(k, u);
  };
  el.hidden = false;
  el.innerHTML = `<div class="card-h vit-h"><button class="vit-tg" data-act="vit-tg" aria-expanded="${open}"><h2>Vitamines et minéraux</h2><span class="muted small num">${nOk}/${rows.length}</span><span class="vit-car" aria-hidden="true">${open ? "▴" : "▾"}</span></button>${helpQ("micro")}</div>
    ${open ? `<p class="muted small">7 derniers jours · ${span}${hasTd ? " + aujourd'hui" : ""}</p>
    ${tipList.length ? `<div class="vit-lows"><p class="vit-lows-h">💡 <b>À ajouter</b></p>${tipList.map(t => `<button class="vit-low" data-act="vit-go" data-k="${t.ks[0]}"><span class="vit-low-t">${esc(t.n[0].toUpperCase() + t.n.slice(1))}</span><span class="vit-low-k">${t.ks.map(k => `<span>${lowOf(k).icon} ${esc(short(lowOf(k).label))}</span>`).join("")}</span></button>`).join("")}</div>` : ""}
    <div class="vit">${VIT_GROUPS.map(([gname, ks]) => `<h3 class="vit-g">${gname}</h3>` + ks.map(k => rows.find(r => r.k === k)).filter(Boolean).map(({ k, label, icon, pct, base, cls: c, val }) => {
      const up = Math.round(pct) > Math.round(base), wb = Math.min(100, base), wt = Math.min(100, pct);
      const sel = VIT.k === k;
      return `<button class="vit-r" data-act="vit-src" data-k="${k}" aria-expanded="${sel}"><span class="vit-i" aria-hidden="true">${icon}</span><span class="vit-n"><b>${label}</b><span class="muted small num">${val}</span></span>
        <b class="vit-p num ${c}">${up ? `<span class="vit-was">${Math.round(base)} → </span>` : ""}${Math.round(pct)} %</b><span class="vit-b" role="img" aria-label="${label} : ${up ? `${Math.round(base)} % sans aujourd'hui, ` : ""}${Math.round(pct)} %"><i class="${c}" style="width:${wb.toFixed(1)}%"></i>${up && wt > wb ? `<i class="${c} td" style="width:${(wt - wb).toFixed(1)}%"></i>` : ""}</span></button>
        ${sel ? detail(k) : ""}`;
    }).join("")).join("")}</div>
    <p class="muted small">Calculé sur ${Math.round(mt.cover * 100)} % de ce que tu as mangé</p>` : ""}`;
}
function renderWeek() {
  const keys = periodKeys(), today = TODAY(), sts = keys.map(dayStats), past = sts.filter(s => s.k <= today);
  const isWeek = H.mode === "week", isQ = H.mode === "quarter", canNext = keys.at(-1) < today,
    when = isWeek ? "cette semaine" : isQ ? "ces 3 mois" : "ce mois-ci", logged = past.filter(s => s.logged), nl = logged.length || 1;
  const title = isWeek || isQ ? `${dateOf(keys[0]).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} – ${dateOf(keys.at(-1)).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`
    : dateOf(keys[0]).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  $$("#histMode button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.hm === H.mode)));
  const cell = st => {
    const fut = st.k > today, plan = fut && st.logged, dd = dateOf(st.k).getDate();
    return `<button class="hday ${st.k === today ? "today" : ""} ${fut ? "fut" : ""} ${plan ? "plan" : ""}" ${fut && !plan ? "disabled" : `data-act="hist-day" data-k="${st.k}"`} aria-label="${esc(fmtDate(st.k))}${plan ? " (prévu)" : ""}">
      ${isWeek ? `<span class="hd-l">${dateOf(st.k).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "")}</span>` : ""}
      <span class="hd-r">${rings(st, isWeek ? 42 : 36, fut && !plan)}${perfect(st) ? `<span class="star" style="--st:${r1((isWeek ? 42 : 36) * 0.31)}px" role="img" aria-label="Journée parfaite">${STAR_SVG}</span>` : ""}</span>
      <span class="hd-n num">${dd}</span></button>`;
  };
  const lead = isWeek ? 0 : (dateOf(keys[0]).getDay() + 6) % 7;
  const fvQ = S.settings.fvShow !== false, nG = fvQ ? 4 : 3;
  const lvl = s => [s.kOk, s.pOk, s.mOk, fvQ && s.fvOk].filter(Boolean).length;
  const heat = () => { const rows = []; for (let i = 0; i < keys.length; i += 7) rows.push(sts.slice(i, i + 7));
    return `<div class="heat">${rows.map(r => `<div class="heat-r"><span class="heat-l">${esc(dateOf(r[0].k).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", ""))}</span>${r.map(s => s.k > today && !s.logged ? `<i class="fut"></i>`
      : `<button class="heat-c ${s.k > today ? "plan" : ""}" data-act="hist-day" data-k="${s.k}" style="--a:${s.logged || s.mins ? (lvl(s) / nG * 100).toFixed(0) : 0}%" aria-label="${esc(fmtDate(s.k))} : ${lvl(s)} objectifs sur ${nG}">${perfect(s) ? "★" : ""}</button>`).join("")}</div>`).join("")}
      <div class="heat-r heat-k"><span class="heat-l"></span>${"LMMJVSD".split("").map(c => `<span>${c}</span>`).join("")}</div></div>
      <div class="hlegend">${helpQ("hist")}<span>Objectifs atteints dans la journée :</span><span class="heat-scale">${Array.from({ length: nG + 1 }, (_, i) => `<i style="--a:${(i / nG * 100).toFixed(0)}%"></i>`).join("")}</span><span>0 → ${nG}</span><span><span class="star">★</span> parfaite</span></div>`; };
  if (isQ) { $("#histCal").innerHTML = `<div class="hnav"><button data-act="hist-prev" aria-label="Période précédente">‹</button><b>${esc(title)}</b><button data-act="hist-next" aria-label="Période suivante" ${canNext ? "" : "disabled"}>›</button></div>${heat()}`; }
  else $("#histCal").innerHTML = `
    <div class="hnav"><button data-act="hist-prev" aria-label="Période précédente">‹</button><b>${esc(title)}</b><button data-act="hist-next" aria-label="Période suivante" ${canNext ? "" : "disabled"}>›</button></div>
    ${isWeek ? "" : `<div class="hgrid hhead">${"LMMJVSD".split("").map(c => `<span>${c}</span>`).join("")}</div>`}
    <div class="hgrid">${"<span></span>".repeat(lead)}${sts.map(cell).join("")}</div>
    <div class="hlegend">${helpQ("hist")}<span><b style="background:var(--accent)"></b>Calories dans la cible</span><span><b style="background:var(--warn)"></b>Calories au-dessus</span><span><b style="background:var(--prot)"></b>Protéines</span><span><b style="background:var(--move)"></b>Bouger ${S.settings.moveGoal || 30} min</span><span><span class="star lg-star">${STAR_SVG}</span> tout atteint</span></div>`;

  const n = past.length || 1;
  const wkN = isWeek ? 1 : Math.max(1, Math.ceil(past.length / 7));
  const renfoDays = past.filter(s => s.renfo).length, renfoGoal = 3 * wkN;
  const fvOn = S.settings.fvShow !== false;
  // one dot per day: filled = goal reached, hollow = missed, faint = future
  const dots = (test, color) => `<div class="hdots ${isWeek ? "wk" : ""}">${sts.map(s => { const fut = s.k > today, ok = test(s);
    return `<i class="${fut ? "fut" + (s.logged && ok ? " on" : "") : ok ? "on" : s.k === today && !s.logged ? "now" : ""}" style="--c:${color}" title="${esc(fmtDate(s.k))}"></i>`; }).join("")}</div>`;
  // today counts in the total only once its goal is reached: a day still going on is never a "miss"
  const goal = (icon, label, v, of, color, hint, test) => (test && (of = sts.filter(s => s.k < today || (s.k === today && test(s))).length), `<div class="hgoal"><span class="hg-i" style="background:color-mix(in srgb, ${color} 16%, transparent);color:${color}">${icon}</span>
    <span class="hg-t"><b>${label}</b><span class="muted small">${hint}</span></span><span class="hg-v num">${of ? `<b>${v}</b>/${of}` : ""}</span>
    ${test ? dots(test, color) : `<div class="hslots">${Array.from({ length: of }, (_, i) => `<i class="${i < v ? "on" : ""}" style="--c:${color}"></i>`).join("")}</div>`}</div>`);
  const prevSts = periodKeys(shiftKey(-1)).map(dayStats), sc = periodScore(sts, today), prevLogged = prevSts.filter(s => s.logged).length;
  const st = streak(), best = Math.max(st, S.settings.bestStreak || 0);
  if (best > (S.settings.bestStreak || 0)) { S.settings.bestStreak = best; save(); }
  const perf = past.filter(perfect).length;
  // the score only means something once a day of the period is over; before that, today's goals in plain words
  const nowSt = sts.find(s => s.k === today), todayN = nowSt ? lvl(nowSt) : 0, period = isWeek ? "la semaine" : isQ ? "ces 3 mois" : "le mois";
  const prevName = isWeek ? "la semaine d'avant" : isQ ? "les 3 mois d'avant" : "le mois d'avant";
  const showPrev = sc.past >= 2 && prevLogged >= 2, live = keys.includes(today);
  const prevSame = periodScore(prevSts.slice(0, sc.past), "9999-99-99"), dGoals = sc.ok - (nowSt ? lvl(nowSt) : 0) - prevSame.ok;
  // prefilled days ahead: what the period will look like if the plan is followed (today and planned days counted whole)
  const planned = sts.filter(s => s.k > today && s.logged), proj = planned.length ? periodScore(sts.filter(s => s.k < today || s.k === today || s.logged), "9999-99-99") : null;
  const tiles = [live && st > 0 && `<div class="h3"><span class="h3-i">🔥</span><b class="num">${st}</b><span class="small muted">jour${st > 1 ? "s" : ""} d'affilée</span></div>`,
    live && best > st && `<div class="h3"><span class="h3-i">🏆</span><b class="num">${best}</b><span class="small muted">record</span></div>`,
    perf > 0 && `<div class="h3"><span class="h3-i star h3-star">${STAR_SVG}</span><b class="num">${perf}</b><span class="small muted">journée${perf > 1 ? "s" : ""} parfaite${perf > 1 ? "s" : ""}</span></div>`].filter(Boolean);
  $("#histGoals").innerHTML = `
    ${sc.past ? `<div class="hhero">
      <div class="hh-ring">${scoreRing(sc.pct, sc.n)}</div>
      <div class="hh-t"><span class="label">${live ? (isWeek ? "Ta semaine" : isQ ? "Tes 3 mois" : "Ton mois") : isWeek ? "Semaine du " + dateOf(keys[0]).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : esc(title)}${helpQ("hist")}</span>
        <b>${cheer(sc.pct)}</b>
        <span class="muted small">${sc.ok} objectif${sc.ok > 1 ? "s" : ""} atteint${sc.ok > 1 ? "s" : ""} sur ${sc.of}, en ${sc.n} jour${sc.n > 1 ? "s" : ""}</span>
        ${showPrev ? `<span class="hh-d ${dGoals > 0 ? "up" : dGoals < 0 ? "down" : ""}">${goalDiff(dGoals, prevName)}</span>` : ""}
        ${proj ? `<span class="hh-d plan">Prévu ${isWeek ? "fin de semaine" : "fin de période"} : ${proj.ok}/${proj.of}</span>` : ""}</div>
    </div>
    ${sc.past >= 2 ? `<p class="hh-msg">${esc(insight(sc, live ? when : ""))}</p>` : ""}`
    : nowSt ? `<div class="hstart"><span class="label">${isWeek ? "Ta semaine" : isQ ? "Tes 3 mois" : "Ton mois"}</span><b>${period[0].toUpperCase() + period.slice(1)} commence</b>
      <span class="muted small">${todayN ? `Aujourd'hui : ${todayN} objectif${todayN > 1 ? "s" : ""} sur ${nG} déjà atteint${todayN > 1 ? "s" : ""}.` : `Aujourd'hui : ${nG} objectifs à atteindre.`} Ton score apparaîtra demain.</span></div>`
    : `<p class="muted small">Pas de jour noté sur cette période.</p>`}
    ${tiles.length ? `<div class="hstats3 n${tiles.length}">${tiles.join("")}</div>` : ""}
    <h2>Objectifs ${isWeek ? "de la semaine" : isQ ? "des 3 mois" : "du mois"}</h2>
    ${goal("🍽️", "Calories dans la cible", past.filter(s => s.kOk).length, past.length, "var(--accent)", `jusqu'à 108 % · ${past.filter(s => s.over).length} jour${past.filter(s => s.over).length > 1 ? "s" : ""} au-dessus`, s => s.kOk)}
    ${goal("🥚", "Protéines", past.filter(s => s.pOk).length, past.length, "var(--prot)", "au moins 80 % de l'objectif", s => s.pOk)}
    ${fvOn ? goal("🥦", `${S.settings.fvGoal || 5} fruits et légumes`, past.filter(s => s.fvOk).length, past.length, "var(--ok)", `en moyenne ${String(r1(logged.reduce((a, s) => a + s.fv, 0) / nl)).replace(".", ",")} portions par jour noté`, s => s.fvOk) : ""}
    ${goal("👟", `Bouger ${S.settings.moveGoal || 30} min`, past.filter(s => s.mOk).length, past.length, "var(--move)", "toutes activités confondues", s => s.mOk)}
    ${goal("💪", "Renforcement", renfoDays, renfoGoal, "var(--danger)", `objectif 3 jours par semaine`, isWeek ? null : s => s.renfo)}`;

  renderMicro();
  renderBadges();
  renderHistCharts();
}

/* ---------- Historique → Détails: one card per chart, key number + trend, smooth curve over the aimed zone ---------- */
const nf = v => Math.round(v).toLocaleString("fr-FR");
const niceMax = v => { const p = 10 ** Math.floor(Math.log10(v || 1)), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };
// monotone cubic curve: smooth, never overshoots between two days
function smoothPath(P) {
  const n = P.length, f = v => v.toFixed(1);
  if (n === 1) return `M${f(P[0].x)},${f(P[0].y)}`;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1].y - P[i].y) / (P[i + 1].x - P[i].x));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], q = a * a + b * b;
    if (q > 9) { const t = 3 / Math.sqrt(q); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let s = `M${f(P[0].x)},${f(P[0].y)}`;
  for (let i = 0; i < n - 1; i++) { const h = (P[i + 1].x - P[i].x) / 3; s += ` C${f(P[i].x + h)},${f(P[i].y + m[i] * h)} ${f(P[i + 1].x - h)},${f(P[i + 1].y - m[i + 1] * h)} ${f(P[i + 1].x)},${f(P[i + 1].y)}`; }
  return s;
}
// pts: { k, label, today, fut, v (null = nothing noted), v2, band: [lo, hi] (hi may be Infinity), ok, over }
function curveChart(id, pts, o) {
  const W = 360, H = 170, L = 34, R = 12, T = 18, B = 22, iw = W - L - R, ih = H - T - B, n = pts.length, bw = iw / n;
  const vals = pts.flatMap(p => [p.v, p.v2, p.band ? p.band[0] : null, p.band && isFinite(p.band[1]) ? p.band[1] : null]).filter(v => v != null && isFinite(v));
  const top = niceMax(Math.max(o.min || 1, ...vals) * 1.1), x = i => L + bw * i + bw / 2, y = v => T + ih - Math.min(v, top) / top * ih;
  const lab = v => v >= 10 ? nf(v) : fr(v);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}"><defs><linearGradient id="gr-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.color}" stop-opacity=".30"/><stop offset="1" stop-color="${o.color}" stop-opacity="0"/></linearGradient></defs>`;
  [0, top / 2, top].forEach(v => { s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" ${v ? 'stroke-dasharray="2 4"' : ""}/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10.5" fill="var(--muted)">${lab(v)}</text>`; });
  // the aimed zone, following each day's goal
  const bp = pts.map((p, i) => p.band ? { x: x(i), lo: y(p.band[0]), hi: y(isFinite(p.band[1]) ? p.band[1] : top) } : null).filter(Boolean);
  if (bp.length) {
    const xl = Math.max(L, bp[0].x - bw / 2), xr = Math.min(W - R, bp.at(-1).x + bw / 2), ed = [{ ...bp[0], x: xl }, ...bp, { ...bp.at(-1), x: xr }];
    s += `<path d="M${ed.map(e => `${e.x.toFixed(1)},${e.hi.toFixed(1)}`).join(" L")} L${[...ed].reverse().map(e => `${e.x.toFixed(1)},${e.lo.toFixed(1)}`).join(" L")} Z" fill="${o.bandColor || o.color}" fill-opacity=".13"/>`;
    s += `<path d="M${ed.map(e => `${e.x.toFixed(1)},${e.lo.toFixed(1)}`).join(" L")}" fill="none" stroke="${o.bandColor || o.color}" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="4 4"/>`;
  }
  const series = (key, color, grad, wdt) => {
    const P = pts.map((p, i) => p[key] != null && !p.fut && !p.today ? { x: x(i), y: y(p[key]) } : null).filter(Boolean); if (!P.length) return;
    const d = smoothPath(P);
    if (P.length > 1) s += `<path d="${d} L${P.at(-1).x.toFixed(1)},${y(0)} L${P[0].x.toFixed(1)},${y(0)} Z" fill="${grad}"/>`;
    s += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${wdt}" stroke-linejoin="round" stroke-linecap="round"/>`;
  };
  series("v", o.color, `url(#gr-${id})`, 3);
  if (o.color2) series("v2", o.color2, `color-mix(in srgb, ${o.color2} 14%, transparent)`, 2);
  const real = pts.map((p, i) => ({ p, i })).filter(({ p }) => p.v != null && !p.fut);
  real.forEach(({ p, i }) => {
    const c = p.over ? "var(--warn)" : o.color;
    s += p.today ? `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.2" fill="var(--surface)" stroke="${c}" stroke-width="2" stroke-dasharray="2.5 2"/>`
      : `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.4" fill="${p.ok || p.over ? c : "var(--surface)"}" stroke="${c}" stroke-width="2"/>`;
  });
  const last = real.filter(({ p }) => !p.today).at(-1) || real.at(-1);
  if (last) { const lx = x(last.i); s += `<text x="${lx.toFixed(1)}" y="${Math.max(11, y(last.p.v) - 14).toFixed(1)}" text-anchor="${lx > W - 40 ? "end" : lx < L + 30 ? "start" : "middle"}" font-size="11.5" font-weight="700" fill="var(--ink)" stroke="var(--surface)" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${lab(last.p.v)}</text>`; }
  pts.forEach((p, i) => {
    if (p.label) s += `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="10.5" fill="${p.today || p.cur ? "var(--ink)" : "var(--muted)"}" font-weight="${p.today || p.cur ? 700 : 400}">${esc(p.label)}</text>`;
    if (p.k && !p.fut) s += `<rect class="hit" x="${(x(i) - bw / 2).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}" fill="transparent" data-act="hist-day" data-k="${p.k}"><title>${esc(fmtDate(p.k))}</title></rect>`;
  });
  return s + "</svg>";
}
const detAgg = () => DT.mode === "quarter" ? " (moyenne par semaine)" : DT.mode === "year" ? " (moyenne par mois)" : "";
function detKeys(back) {
  const t = TODAY(), m = DT.mode, range = (a, b) => { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; };
  if (m === "week") return weekKeys(addDays(t, -7 * back));
  if (m === "quarter") { const end = addDays(weekKeys(t)[6], -91 * back); return range(addDays(end, -90), end); }
  const d = dateOf(t);
  if (m === "year") { const a = new Date(d.getFullYear(), d.getMonth() - 11 - 12 * back, 1), b = new Date(d.getFullYear(), d.getMonth() + 1 - 12 * back, 0); return range(keyOf(a), keyOf(b)); }
  return range(keyOf(new Date(d.getFullYear(), d.getMonth() - back, 1)), keyOf(new Date(d.getFullYear(), d.getMonth() - back + 1, 0)));
}
function renderHistCharts() {
  const el = $("#histCharts"); if (!el) return;
  $$("#detMode button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.dm === DT.mode)));
  const today = TODAY(), isWeek = DT.mode === "week", isQ = DT.mode === "quarter", isY = DT.mode === "year";
  const sts = detKeys(0).map(dayStats), prevSts = detKeys(1).map(dayStats), prevName = { week: "sem. d'avant", month: "mois d'avant", quarter: "3 mois d'avant", year: "année d'avant" }[DT.mode];
  const wOn = S.settings.waterShow !== false, wG = S.settings.waterGoal || 8;
  const fvOn = S.settings.fvShow !== false, mg = S.settings.moveGoal || 30, fvG = S.settings.fvGoal || 5;
  const food = arr => arr.filter(s => s.logged && s.k <= today), past = arr => arr.filter(s => s.k <= today);
  const done = arr => arr.filter(s => s.logged && s.k < today), doneAll = arr => arr.filter(s => s.k < today);
  const avg = (arr, f) => arr.length ? arr.reduce((a, s) => a + f(s), 0) / arr.length : null;
  const Lg = done(sts), PLg = done(prevSts), Ps = doneAll(sts), PPs = doneAll(prevSts), anyFood = food(sts).length, anyDay = past(sts).length;
  const wait = `<p class="hc-sub">Ta moyenne apparaîtra demain, une fois la journée finie.</p>`;
  const renfo = s => s.d.acts.filter(isRenfo).reduce((a, x) => a + x.min, 0);
  // "3 jours sur 5", "aucun jour sur 2", "1 jour sur 1"
  const hit = (n, of) => `${n ? n : "aucun"} jour${n > 1 ? "s" : ""} sur ${of}`;
  // trend against the period before: green when it goes the right way
  const trend = (cur, prev, unit, good, dec) => {
    if (cur == null || prev == null) return "";
    const d = cur - prev, v = dec ? fr(Math.abs(d)) : nf(Math.abs(d));
    if (v === "0") return `<span class="htr">= ${prevName}</span>`;
    return `<span class="htr ${good(d) ? "up" : "down"}">${d > 0 ? "↗ +" : "↘ −"}${v}${unit} vs ${prevName}</span>`;
  };
  const groups = [];
  if (isQ) for (let i = 0; i < sts.length; i += 7) groups.push(sts.slice(i, i + 7));
  else if (isY) { for (const s of sts) { const m = s.k.slice(0, 7); if (groups.at(-1)?.[0].k.slice(0, 7) === m) groups.at(-1).push(s); else groups.push([s]); } }
  else sts.forEach(s => groups.push([s]));
  const lab = (g, i) => { const d = dateOf(g[0].k); return isY ? (i % 2 === 1 ? d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "") : "") : isQ ? (i % 2 === 0 ? `${d.getDate()}/${d.getMonth() + 1}` : "") : isWeek ? d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "") : (i % 5 === 0 ? String(d.getDate()) : ""); };
  const pts = f => groups.map((g, i) => { const lg = food(g), one = !isQ && !isY ? g[0] : null; return { k: one?.k, label: lab(g, i), today: !!one && one.k === today, cur: g.some(s => s.k === today), fut: g.every(s => s.k > today), ...f(g, lg, one) }; });
  const card = (key, title, big, unit, tr, sub, chart, legend) => `<section class="hcard"><div class="hc-h"><h3>${title}</h3>${helpQ(key)}</div>
    ${big != null ? `<div class="hc-big"><b class="num">${big}</b><span class="u">${unit}</span>${tr}</div>` : ""}${sub ? `<p class="hc-sub">${sub}</p>` : ""}
    ${chart ? `<div class="hc-svg">${chart}</div>` : ""}${legend ? `<div class="hc-leg">${legend}</div>` : ""}</section>`;
  const LN = c => `<i class="ln" style="background:${c}"></i>`, BD = c => `<i class="bd" style="background:${c}"></i>`, DOT = c => `<i class="dt" style="background:${c}"></i>`;
  const none = `<p class="hc-sub">Pas de repas noté sur cette période.</p>`;
  let html = "";

  // calories
  {
    const a = avg(Lg, s => s.t.kcal), pa = avg(PLg, s => s.t.kcal), tg = avg(Lg, s => s.tg.kcal), ptg = avg(PLg, s => s.tg.kcal);
    const ok = Lg.filter(s => s.kOk).length, over = Lg.filter(s => s.over).length;
    const chart = curveChart("kcal", pts((g, lg) => { const v = avg(lg, s => s.t.kcal), t = avg(lg.length ? lg : g, s => s.tg.kcal); return { v, band: [0, t * 1.08], ok: v != null && v <= t * 1.08, over: v != null && v > t * 1.08 }; }), { color: "var(--accent)", min: 1500, label: "Calories" });
    html += card("hkcal", "Calories", a != null ? nf(a) : null, "kcal / jour", a != null && pa != null ? trend(a, pa, "", d => Math.abs(a - tg) <= Math.abs(pa - ptg)) : "",
      Lg.length ? `Dans la cible : ${hit(ok, Lg.length)}${over ? ` · au-dessus : ${over}` : ""}` : anyFood ? wait : "", anyFood ? chart : none,
      anyFood ? `<span>${LN("var(--accent)")}mangé</span><span>${BD("var(--accent)")}zone visée</span><span>${DOT("var(--warn)")}au-dessus</span>` : "");
  }
  // protein
  {
    const a = avg(Lg, s => s.t.p), pa = avg(PLg, s => s.t.p), tg = r0(avg(Lg.length ? Lg : Ps, s => s.tg.p) || targets(day()).p), ok = Lg.filter(s => s.pOk).length;
    const chart = curveChart("prot", pts((g, lg) => { const v = avg(lg, s => s.t.p), t = avg(lg.length ? lg : g, s => s.tg.p); return { v, band: [t * 0.8, Infinity], ok: v != null && v >= t * 0.8 }; }), { color: "var(--prot)", min: 60, label: "Protéines" });
    html += card("hprot", "Protéines", a != null ? r0(a) : null, "g / jour", trend(a, pa, " g", d => d > 0), Lg.length ? `Objectif atteint (80 % de ${tg} g) : ${hit(ok, Lg.length)}` : anyFood ? wait : "", anyFood ? chart : none,
      anyFood ? `<span>${LN("var(--prot)")}mangé</span><span>${BD("var(--prot)")}à partir de 80 %</span>` : "");
  }
  // where the calories come from
  if (anyFood) {
    const ML = Lg.length ? Lg : food(sts), sum = f => ML.reduce((a, s) => a + f(s), 0), kp = sum(s => s.t.p) * 4, kg = sum(s => s.t.g) * 4, kl = sum(s => s.t.l) * 9, tot = kp + kg + kl || 1;
    const tp = sum(s => s.tg.p) * 4, tgg = sum(s => s.tg.g) * 4, tl = sum(s => s.tg.l) * 9, ttot = tp + tgg + tl || 1;
    const pc = v => Math.round(v * 100), me = [pc(kp / tot), pc(kg / tot), pc(kl / tot)], aim = [pc(tp / ttot), pc(tgg / ttot), pc(tl / ttot)];
    const C = ["var(--prot)", "var(--carb)", "var(--fat)"], N = ["Prot.", "Gluc.", "Lip."];
    const bar = (arr, cls) => `<div class="mbar ${cls}">${arr.map((v, i) => `<span style="flex:${v} 1 0;background:${C[i]}">${v >= 9 ? v + " %" : ""}</span>`).join("")}</div>`;
    html += `<section class="hcard hc-mac"><div class="hc-h"><h3>D'où viennent tes calories</h3>${helpQ("hmac")}</div>
      <div class="hc-big mac">${me.map((v, i) => `<span><b class="num" style="color:${C[i]}">${v} %</b><span class="u">${N[i]}</span></span>`).join("")}</div>
      <div class="mrow"><span>Toi</span>${bar(me, "")}</div><div class="mrow"><span>Cible</span>${bar(aim, "tg")}</div></section>`;
  }
  // water (same order as on the Assiette: water, then fruits and vegetables)
  if (wOn) {
    const wd = arr => arr.filter(s => s.k < today && (s.d.water || 0) > 0), W = wd(sts), PW = wd(prevSts), anyW = sts.some(s => s.k <= today && (s.d.water || 0) > 0);
    const a = avg(W, s => s.d.water), pa = avg(PW, s => s.d.water), ok = W.filter(s => s.d.water >= wG).length, ml = S.settings.waterMl || 250;
    const chart = curveChart("water", pts(g => { const p = g.filter(s => s.k <= today && (s.d.water || 0) > 0); const v = avg(p, s => s.d.water); return { v, band: [wG, Infinity], ok: v != null && v >= wG }; }), { color: "var(--move)", min: wG * 1.3, label: "Eau" });
    html += card("hwater", "Eau", a != null ? fr(a) : null, `verres / jour · ${fr(a * ml / 1000 || 0)} L`, trend(a, pa, "", d => d > 0, true), W.length ? `Objectif de ${wG} verres atteint : ${hit(ok, W.length)}` : anyW ? wait : "",
      anyW ? chart : `<p class="hc-sub">Pas d'eau notée sur cette période.</p>`, anyW ? `<span>${LN("var(--move)")}verres</span><span>${BD("var(--move)")}objectif atteint</span>` : "");
  }
  // fruits and vegetables
  if (fvOn) {
    const a = avg(Lg, s => s.fv), pa = avg(PLg, s => s.fv), ok = Lg.filter(s => s.fvOk).length;
    const chart = curveChart("fv", pts((g, lg) => { const v = avg(lg, s => s.fv); return { v, band: [fvG, Infinity], ok: v != null && v >= fvG }; }), { color: "var(--ok)", min: fvG * 1.3, label: "Fruits et légumes" });
    html += card("hfv", "Fruits et légumes", a != null ? fr(a) : null, "portions / jour", trend(a, pa, "", d => d > 0, true), Lg.length ? `Objectif de ${fvG} portions atteint : ${hit(ok, Lg.length)}` : anyFood ? wait : "", anyFood ? chart : none,
      anyFood ? `<span>${LN("var(--ok)")}portions</span><span>${BD("var(--ok)")}objectif atteint</span>` : "");
  }
  // activity
  {
    const days = Ps.length || 1, tot = Ps.reduce((a, s) => a + s.mins, 0), a = Ps.length ? tot / days : null, pa = PPs.length ? PPs.reduce((x, s) => x + s.mins, 0) / PPs.length : null;
    const ok = Ps.filter(s => s.mOk).length, kc = Ps.reduce((x, s) => x + s.d.acts.reduce((b, y) => b + (y.kcal || 0), 0), 0), rf = Ps.some(s => renfo(s) > 0);
    const chart = curveChart("move", pts(g => { const p = past(g); if (!p.length) return { v: null }; const v = p.reduce((x, s) => x + s.mins, 0) / p.length; return { v, v2: p.reduce((x, s) => x + renfo(s), 0) / p.length, band: [mg, Infinity], ok: v >= mg }; }),
      { color: "var(--move)", color2: rf ? "var(--danger)" : null, min: mg * 1.3, label: "Minutes d'activité" });
    html += card("hmove", "Activité", a != null ? r0(a) : null, "min / jour", trend(a, pa, " min", d => d > 0),
      Ps.length ? `Objectif de ${mg} min atteint : ${hit(ok, Ps.length)} · ${nf(kc)} kcal dépensées` : anyDay ? wait : "", anyDay ? chart : "",
      anyDay ? `<span>${LN("var(--move)")}toutes activités</span>${rf ? `<span>${LN("var(--danger)")}renfo</span>` : ""}<span>${BD("var(--move)")}objectif atteint</span>` : "");
  }
  el.innerHTML = html;
}

// after a pinch-zoom to tap a small day, come back to normal size: briefly locking the scale resets it on phones
function resetZoom() {
  if (!(window.visualViewport?.scale > 1.01)) return;
  const m = document.querySelector('meta[name="viewport"]'); if (!m) return;
  const c = m.getAttribute("content");
  m.setAttribute("content", c + ", maximum-scale=1");
  setTimeout(() => m.setAttribute("content", c), 400);
}
function openHistDay(k) {
  const st = dayStats(k), d = st.d;
  const row = (ok, color, label, val, hint) => `<div class="hd-row"><span class="dot" style="background:${color}"></span><span><b>${label}</b><br><span class="muted small num">${val}</span></span><span class="hd-ok ${ok ? "ok" : ""}">${ok ? "✓ atteint" : hint}</span></div>`;
  const meals = MEALS.map(([m, l]) => { const s = mealSub(d, m); return s.k ? `<div class="hd-meal"><span>${MEAL_ICON[m]} ${l}</span><span class="num">${r0(s.k)} kcal</span></div>` : ""; }).join("");
  openModal(sheet(dateOf(k).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }), `
    <div class="hd-top">${rings(st, 120)}${perfect(st) ? `<span class="hd-perfect">★ Journée parfaite</span>` : ""}</div>
    ${row(st.kOk, st.over ? "var(--warn)" : "var(--accent)", "Calories", `${r0(st.t.kcal)} / ${st.tg.kcal} kcal`, st.over ? "au-dessus" : st.logged ? "en dessous" : "rien de noté")}
    ${row(st.pOk, "var(--prot)", "Protéines", `${r0(st.t.p)} / ${st.tg.p} g`, st.logged ? `il ${k > TODAY() ? "manque" : "manquait"} ${r0(st.tg.p - st.t.p)} g` : "rien de noté")}
    ${S.settings.fvShow !== false ? row(st.fvOk, "var(--ok)", "Fruits et légumes", `${String(r1(st.fv)).replace(".", ",")} / ${st.fvGoal} portions`, st.logged ? `encore ${String(r1(st.fvGoal - st.fv)).replace(".", ",")}` : "rien de noté") : ""}
    ${row(st.mOk, "var(--move)", "Bouger", `${st.mins} / ${st.goal} min${st.renfo ? " · 💪 renfo" : ""}`, st.mins ? `encore ${st.goal - st.mins} min` : "pas d'activité")}
    ${meals ? `<h3>Repas</h3><div class="hd-meals">${meals}</div>` : ""}
    ${d.acts.length ? `<h3>Activités</h3><div class="hd-meals">${d.acts.map(a => `<div class="hd-meal"><span>${actIcon(a)} ${esc(a.detail || a.name)}</span><span class="num">${a.min} min · ${a.kcal} kcal</span></div>`).join("")}</div>` : ""}
    <div class="actions"><button class="btn primary" data-act="hist-open" data-k="${k}">Voir ou modifier ce jour</button></div>`));
}


// Body measures over time: inBody reference + "Suivi des mesures".
const WC = { k: "poids" };
const WK = { poids: ["Poids", "kg", "var(--accent)"], poitrine: ["Poitrine", "cm", "var(--fat)"], taille: ["Taille", "cm", "var(--carb)"], hanches: ["Hanches", "cm", "var(--accent)"], tgc: ["Gras", "%", "var(--fat)"], mue: ["Muscle eufy", "kg", "var(--prot)"], mms: ["Muscle MMS", "kg", "var(--prot)"],
  mus: ["Muscle %", "%", "var(--prot)"], hyd: ["Eau", "%", "var(--move)"], os: ["Os", "kg", "var(--muted)"] };
const TOURS = ["poitrine", "taille", "hanches"]; // shown together, on one chip « Tours »
const WK_UP = ["mue", "mms", "mus", "hyd", "os"]; // going up is the goal for these (down for weight, fat, waist)
// one measure per date: a new value fills in that date without erasing the others
function addMeasure(date, vals) {
  const id = "m" + date.replace(/-/g, ""), cur = S.measures[id] || { date };
  const next = { ...cur, date };
  for (const [k, v] of Object.entries(vals)) if (v > 0) next[k] = r1(v);
  S.measures[id] = next;
  const latest = Object.values(S.measures).filter(m => m.poids).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (latest?.poids) S.settings.weight = latest.poids;
}
// eufy's muscle (kg) isn't sent to Google Health: it is weight − fat − bones. A day where it was noted by hand gives the bones, the other days follow.
// eufyBones: that part in kg, 0 when a value is missing or the muscle can't be eufy's « masse musculaire » (skeletal muscle, a %, a typo).
const eufyBones = m => { const lean = num(m.poids) * (1 - num(m.tgc) / 100), b = lean - num(m.mue); return num(m.poids) > 0 && num(m.tgc) > 0 && num(m.mue) > 0 && b > 0 && b < lean * 0.12 ? b : 0; };
// fills in mue (mueC: true = computed) from the last noted day before each date, or the first one after it
function withMuscle(list) {
  const refs = list.filter(m => !m.ref && eufyBones(m)); if (!refs.length) return list;
  return list.map(m => {
    if (m.ref || num(m.mue) > 0 || !(num(m.poids) > 0 && num(m.tgc) > 0)) return m;
    return { ...m, mue: r1(num(m.poids) * (1 - num(m.tgc) / 100) - eufyBones(refs.filter(r => r.date <= m.date).at(-1) || refs[0])), mueC: true };
  });
}
function measureSeries() {
  const ib = S.settings.inbody;
  return withMuscle([...(ib && ib.date ? [{ id: "ib", date: ib.date, poids: ib.poids, tgc: ib.tgc, mms: ib.mms, taille: ib.taille, ref: true }] : []), ...Object.entries(S.measures).map(([id, m]) => ({ id, ...m }))]
    .filter(m => m.date).sort((a, b) => a.date.localeCompare(b.date)));
}
function lineChart(pts, unit, color) {
  const W = 360, H = 190, L = 36, R = 10, T = 24, B = 24, iw = W - L - R, ih = H - T - B;
  const vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = Math.max(0.5, (hi - lo) * 0.25), min = lo - pad, max = hi + pad;
  const t0 = dateOf(pts[0].date).getTime(), t1 = dateOf(pts.at(-1).date).getTime(), span = Math.max(1, t1 - t0);
  const x = d => L + (pts.length === 1 ? iw / 2 : (dateOf(d).getTime() - t0) / span * iw), y = v => T + ih - (v - min) / (max - min) * ih;
  const step = (max - min) / 4, ticks = Array.from({ length: 5 }, (_, i) => min + step * i);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = `${path} L${x(pts.at(-1).date).toFixed(1)},${T + ih} L${x(pts[0].date).toFixed(1)},${T + ih} Z`;
  const fmtD = d => dateOf(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", "");
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe">`;
  ticks.forEach(v => { s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fr(v)}</text>`; });
  s += `<path d="${area}" fill="${color}" fill-opacity=".10"/><path d="${path}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  pts.forEach((p, i) => {
    const last = i === pts.length - 1;
    s += `<circle cx="${x(p.date)}" cy="${y(p.v)}" r="${last ? 5.5 : 4}" fill="${last ? color : "var(--surface)"}" stroke="${color}" stroke-width="2.5"/>`;
    if (last || i === 0) s += `<text x="${x(p.date)}" y="${y(p.v) - 11}" text-anchor="${pts.length === 1 ? "middle" : last ? "end" : "start"}" font-size="13" font-weight="700" fill="var(--ink)">${fr(p.v)} ${unit}</text>`;
  });
  // first and last dates always, the ones between only where they have room (a label is about 40 wide)
  let end = L + 40;
  const labs = (pts.length <= 6 ? pts : [pts[0], pts[Math.floor(pts.length / 2)], pts.at(-1)]).filter((p, i, a) => {
    if (i === 0 || i === a.length - 1) return true;
    const c = x(p.date), ok = c - 20 > end + 6 && c + 20 < W - R - 46;
    if (ok) end = c + 20;
    return ok;
  });
  labs.forEach((p, i) => { s += `<text x="${x(p.date)}" y="${H - 6}" text-anchor="${pts.length === 1 ? "middle" : p === pts[0] ? "start" : p === pts.at(-1) ? "end" : "middle"}" font-size="11" fill="var(--muted)">${fmtD(p.date)}</text>`; });
  return s + "</svg>";
}
// several measures on one chart: each line is the change since its first value, so small changes stay visible
function gapChart(series) {
  const W = 360, H = 190, L = 36, R = 12, T = 14, B = 24, iw = W - L - R, ih = H - T - B;
  const vs = series.flatMap(s => s.pts.map(p => p.d)), dates = [...new Set(series.flatMap(s => s.pts.map(p => p.date)))].sort();
  const lo = Math.min(...vs), hi = Math.max(...vs), step = [0.5, 1, 2, 5, 10, 20].find(x => (hi - lo) / x <= 4) || 50;
  const min = Math.floor(lo / step) * step, max = Math.max(Math.ceil(hi / step) * step, min + step);
  const t0 = dateOf(dates[0]).getTime(), span = Math.max(1, dateOf(dates.at(-1)).getTime() - t0);
  const x = d => L + (dateOf(d).getTime() - t0) / span * iw, y = v => T + ih - (v - min) / (max - min) * ih;
  const fmtD = d => dateOf(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", "");
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution des tours, en cm depuis la première mesure">`;
  for (let v = min; v <= max + 1e-6; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${Math.abs(v) < 1e-6 ? "var(--muted)" : "var(--line)"}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${sgn(v)}</text>`;
  for (const { pts, color } of series) {
    s += `<path d="${pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.d).toFixed(1)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach((p, i) => { const last = i === pts.length - 1; s += `<circle cx="${x(p.date)}" cy="${y(p.d)}" r="${last ? 5.5 : 4}" fill="${last ? color : "var(--surface)"}" stroke="${color}" stroke-width="2.5"/>`; });
  }
  const labs = dates.length <= 5 ? dates : [dates[0], dates[Math.floor(dates.length / 2)], dates.at(-1)];
  let px = -99; // two close dates: only the first is written
  labs.forEach((d, i) => { const end = i === labs.length - 1, X = x(d); if (X - px < 46 && i) return; if (!end && i && x(labs.at(-1)) - X < 46) return; px = X;
    s += `<text x="${X}" y="${H - 6}" text-anchor="${!i ? "start" : end ? "end" : "middle"}" font-size="11" fill="var(--muted)">${fmtD(d)}</text>`; });
  return s + "</svg>";
}
const sgn = v => { const x = r1(v); return `${x > 0 ? "+" : x < 0 ? "−" : ""}${fr(Math.abs(x))}`; };
function toursView(all) {
  const series = TOURS.map(k => {
    const raw = all.filter(m => num(m[k]) > 0).map(m => ({ date: m.date, v: num(m[k]) }));
    return { k, label: WK[k][0], color: WK[k][2], pts: raw.map(p => ({ ...p, d: r1(p.v - raw[0].v) })) };
  }).filter(s => s.pts.length);
  const many = series.filter(s => s.pts.length > 1);
  const first = many.map(s => s.pts[0].date).sort()[0];
  return `<div class="wc-tours">${series.map(({ k, label, color, pts }) => { const l = pts.at(-1);
      return `<div><span class="wt-l"><i style="background:${color}"></i>${label}</span><b class="num">${fr(l.v)} <small>cm</small></b>${pts.length > 1 ? `<span class="num small ${k === "taille" && l.d ? l.d < 0 ? "good" : "bad" : "muted"}">${l.d ? `${sgn(l.d)} cm` : "stable"}</span>` : ""}</div>`; }).join("")}</div>
    ${many.length ? `<span class="muted small">Écart en cm depuis le ${esc(fmtDate(first))}</span><div class="chart wc">${gapChart(many)}</div>` : ""}`;
}
function renderWeightCard() {
  const card = $("#weightCard"); if (!card) return;
  const all = measureSeries(), tours = WC.k === "tours", [lab, unit, color] = WK[WC.k] || [];
  const pts = all.filter(m => num(m[WC.k]) > 0).map(m => ({ date: m.date, v: num(m[WC.k]) }));
  const first = pts[0], last = pts.at(-1), d = pts.length > 1 ? last.v - first.v : 0;
  // for fat and weight going down is the goal; for muscle going up
  const good = WK_UP.includes(WC.k) ? d > 0 : d < 0;
  const todayW = S.measures["m" + TODAY().replace(/-/g, "")]?.poids;
  const ms = [...all].reverse(), mv = v => v ? esc(fr(num(v))) : "–";
  const has = Object.keys(WK).filter(k => k === "poids" || all.some(m => num(m[k]) > 0)); // chips and columns only for what was ever measured
  const chips = [...new Set(has.map(k => TOURS.includes(k) ? "tours" : k))].map(k => [k, k === "tours" ? "Tours" : WK[k][0]]);
  if (tours && !chips.some(c => c[0] === "tours")) { WC.k = "poids"; return renderWeightCard(); }
  card.innerHTML = `<div class="card-h"><h2>Mon évolution${helpQ("meas")}</h2></div>
    <div class="weigh"><span>⚖️ <b>Mon poids aujourd'hui</b></span><span class="weigh-in"><input type="number" id="qW" step="0.1" min="20" max="300" inputmode="decimal" value="${todayW ? esc(todayW) : ""}" placeholder="${esc(fr(S.settings.weight || 60))}" aria-label="Poids du jour en kg"><span>kg</span><button class="btn primary" data-act="q-weigh">${todayW ? "Modifier" : "Noter"}</button>${libraSupported() ? `<button class="btn soft bt-w" data-act="libra" aria-label="Me peser avec la balance Bluetooth">${BT_ICON}</button>` : ""}</span></div>
    <button class="btn soft wc-more" data-act="meas-open"><span aria-hidden="true">＋</span> Autres mesures</button>
    ${all.length ? `<div class="chips" role="group" aria-label="Mesure">${chips.map(([k, l]) => `<button class="chip sm" data-act="wc" data-k="${k}" aria-pressed="${k === WC.k}">${l}</button>`).join("")}</div>` : ""}
    ${tours ? toursView(all) : pts.length ? `${pts.length > 1 ? `<div class="wc-d"><b class="num ${Math.abs(d) < 0.05 ? "" : good ? "good" : "bad"}">${d > 0 ? "+" : d < 0 ? "−" : ""}${fr(Math.abs(d))} ${unit}</b><span class="muted small">depuis le ${esc(fmtDate(first.date))}</span></div>` : ""}
      <div class="chart wc">${lineChart(pts, unit, color)}</div>
`
    : all.length ? `<p class="muted small">Pas encore de ${lab.toLowerCase()} noté.</p>` : ""}
    ${ms.length ? `<details class="bd-more wc-hist" data-fold="mhist" ${FOLD.mhist ? "open" : ""}><summary>Historique (${ms.length})</summary>
      <div class="tablewrap"><table class="mtable"><thead><tr><th>Date</th>${has.map(k => { const [n, sub] = WK[k][0].replace(" %", "").split(" "); return `<th>${n}<br><span>${sub ? sub + " · " : ""}${WK[k][1]}</span></th>`; }).join("")}<th></th></tr></thead><tbody>${ms.map(m => `<tr><td class="num">${esc(dateOf(m.date).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }))}</td>${has.map(k => `<td class="num">${k === "mue" && m.mueC ? "≈ " : ""}${mv(m[k])}</td>`).join("")}<td>${m.ref ? `<span class="mref" title="Bilan de départ">★</span>` : `<button class="btn ghost sm" data-act="del-measure" data-id="${esc(m.id)}" aria-label="Supprimer la mesure du ${esc(fmtDate(m.date))}">✕</button>`}</td></tr>`).join("")}</tbody></table></div></details>` : ""}`;
}
// fat, muscle and body measurements: noted now and then, in a sheet (the weight has its own line on the card)
const MEAS_F = [["tgc", "Masse grasse (%)", 0.1], ["mue", "Muscle eufy (kg)", 0.1], ["mms", "Muscle MMS (kg)", 0.1], ["poitrine", "Tour de poitrine (cm)", 0.5], ["taille", "Tour de taille (cm)", 0.5], ["hanches", "Tour de hanches (cm)", 0.5]];
function openMeas() {
  const k = TODAY(), fld = tr => MEAS_F.filter(([f]) => TOURS.includes(f) === tr).map(([f, l, st]) => `<div class="field"><label for="m_${f}">${tr ? WK[f][0] : l}</label><input type="number" id="m_${f}" step="${st}" min="0" inputmode="decimal"></div>`).join("");
  openModal(sheet("Autres mesures", `<div class="meas-s">
      <div class="field"><label for="mDate">Date</label><input type="date" id="mDate" value="${k}" max="${k}"></div>
      <section><h3>Composition${helpQ("mue")}</h3><div class="form-grid">${fld(false)}</div></section>
      <section><h3>Mensurations <span class="muted small">en cm</span></h3><div class="form-grid tri">${fld(true)}</div></section>
    </div>`, "", `<button class="btn primary wide" data-act="meas-save">Enregistrer</button>`));
  // a date already measured shows its values, to correct them
  const fill = d => { const m = S.measures["m" + d.replace(/-/g, "")] || {}; MEAS_F.forEach(([f]) => { $("#m_" + f).value = m[f] ?? ""; }); };
  fill(k); $("#mDate").onchange = e => fill(e.target.value || k);
}
function saveMeas() {
  const date = $("#mDate").value || TODAY(), vals = Object.fromEntries(MEAS_F.map(([f]) => [f, num($("#m_" + f).value)]));
  if (!Object.values(vals).some(v => v > 0)) { toast("Note au moins une mesure"); return $("#m_tgc").focus(); }
  const cur = S.measures["m" + date.replace(/-/g, "")] || {}, day = { ...cur, ...(vals.tgc > 0 ? { tgc: vals.tgc } : {}), mue: vals.mue };
  const muNew = vals.mue > 0 && vals.mue !== num(cur.mue), full = num(day.poids) > 0 && num(day.tgc) > 0;
  if (muNew && full && !eufyBones(day)) { toast("Muscle à vérifier : prends « Masse musculaire » en kg dans eufy"); return $("#m_mue").focus(); }
  addMeasure(date, vals);
  // the curve shows what was just noted (a day being corrected comes with its other values already filled in)
  const noted = MEAS_F.map(([f]) => f).filter(f => vals[f] > 0), chg = noted.filter(f => vals[f] !== num(cur[f])), f = chg.length ? chg : noted; WC.k = f.every(x => TOURS.includes(x)) ? "tours" : f.includes(WC.k) || (WC.k === "tours" && f.some(x => TOURS.includes(x))) ? WC.k : f.find(x => !TOURS.includes(x));
  save(); closeModal(); renderAll(); toast(!muNew ? "Mesures notées" : full ? "Muscle noté · calculé pour tes autres pesées" : `Muscle noté. Pour le calculer ensuite, il manque ${num(day.poids) > 0 ? "la masse grasse" : num(day.tgc) > 0 ? "le poids" : "le poids et la masse grasse"} de ce jour`);
}

/* ---------- Bluetooth scale (Runtastic Libra): today's weight and body composition, saved at once ---------- */
const BT_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>`;
const LB_ACT = { assise: 1, peu: 2, active: 3 };
const LB_ERR = { connect: "La balance ne répond pas", timeout: "La balance ne répond plus", lost: "Connexion perdue", full: "La balance est pleine", name: "Un profil « NAB » existe déjà", add: "La balance a refusé le profil", delete: "La balance n'a pas supprimé le profil", measure: "La balance n'a pas lancé la pesée" };
let LB = null, LP = null; // LB: running Bluetooth job; LP: open profiles sheet { ses, users, max, ask }
function lbShow(state, info = {}) {
  const el = $("#lbBody"); if (!el) return;
  const v = {
    pick: ["👣", "Tapote la balance", "puis choisis-la dans la liste"],
    connect: ["🔗", "Connexion…", ""],
    step: ["👣", "Monte sur la balance", "pieds nus"],
    live: ["⚖️", `${fr(info.kg)} kg`, info.stable ? "Analyse…" : "Ne bouge pas"],
    error: ["⚠️", info.msg, info.step ? `étape ${info.step}/${LIBRA_STEPS}` : ""],
  }[state];
  if (!v) return;
  const [icon, big, small] = v, err = state === "error", prof = err && (info.code === "full" || info.code === "name" || info.code === "add");
  el.hidden = false;
  el.innerHTML = `<span class="lb-i" aria-hidden="true">${icon}</span><b class="${err ? "lb-err" : "lb-big num"}">${esc(big)}</b><span class="muted small">${esc(small)}</span>
    ${err ? `<div class="lb-btns">${prof ? `<button class="btn primary" data-act="libra-prof">Profils de la balance</button>` : ""}<button class="btn ${prof ? "soft" : "primary"}" data-act="${info.retry || "libra"}">Réessayer</button></div>` : ""}`;
}
const lbFail = (e, retry) => e.code === "cancel" ? closeModal() : lbShow("error", { msg: LB_ERR[e.code] ?? "Bluetooth indisponible", step: e.step, code: e.code, retry });
async function libraWeigh() {
  const p = S.settings.prof || {};
  if (!(num(p.age) > 0 && num(p.h) > 0 && p.sex)) { toast("Remplis d'abord « Moi » dans ton profil"); return; }
  const ctl = new AbortController(); LB = ctl;
  openModal(sheet("Pesée Bluetooth", `<div class="lb" id="lbBody" role="status" aria-live="polite"></div><button class="linkbtn lb-prof" data-act="libra-prof">⚙️ Profils de la balance</button>`), () => ctl.abort());
  lbShow("pick");
  try {
    const r = await weighLibra({ uid: S.settings.libra?.uid, user: { sex: p.sex, age: r0(num(p.age)), h: r0(num(p.h)), act: LB_ACT[p.act] || 2 }, signal: ctl.signal,
      onState: (st, info) => { if (st === "uid") { S.settings.libra = { uid: info }; save(); } else lbShow(st, info); } });
    const id = "m" + TODAY().replace(/-/g, ""), before = S.measures[id] ? { ...S.measures[id] } : null;
    addMeasure(TODAY(), { poids: r.kg, tgc: r.fat, hyd: r.water, mus: r.muscle, os: r.bone });
    WC.k = "poids"; save(); if (LB === ctl) closeModal(); fillSettings(); renderAll();
    toast(`${fr(r.kg)} kg noté${r.fat ? ` · ${fr(r.fat)} % de gras` : ""}`, ["Annuler", () => {
      if (before) S.measures[id] = before; else delete S.measures[id];
      const latest = measureSeries().filter(m => num(m.poids) > 0).at(-1); if (latest) S.settings.weight = num(latest.poids);
      save(); fillSettings(); renderAll(); toast("Pesée annulée");
    }]);
  } catch (e) {
    if (LB === ctl && e.code !== "abort") lbFail(e, "libra");
  } finally { if (LB === ctl) LB = null; }
}
// profiles stored on the scale: see them, delete one (the connection stays open while the sheet is)
async function libraProfiles() {
  const ctl = new AbortController(); LB = ctl;
  openModal(sheet("Profils de la balance", `<div class="lb" id="lbBody" role="status" aria-live="polite"></div><div id="lpList"></div>`), () => { ctl.abort(); LP?.ses.close(); LP = null; });
  lbShow("pick");
  try {
    const ses = await openLibra({ onState: lbShow, signal: ctl.signal });
    const { users, max } = await ses.list();
    if (LB !== ctl) { ses.close(); return; }
    LP = { ses, users, max, ask: null }; renderLP();
  } catch (e) {
    if (LB === ctl && e.code !== "abort") lbFail(e, "libra-prof");
  } finally { if (LB === ctl) LB = null; }
}
function renderLP() {
  const el = $("#lpList"); if (!el || !LP) return;
  $("#lbBody").hidden = true;
  const mine = u => u.uid === S.settings.libra?.uid || u.name.toUpperCase() === NAB, n = LP.users.length;
  el.innerHTML = `<div class="lp-h"><b class="num">${n} profil${n > 1 ? "s" : ""}${LP.max ? ` sur ${LP.max}` : ""}</b>${helpQ("lbprof")}</div>
    ${n ? `<ul class="lp">${LP.users.map(u => LP.ask === u.uid
      ? `<li class="lp-r ask"><span>Supprimer <b>${esc(u.name || "?")}</b> (${u.year}) ?</span><span class="lp-b"><button class="btn danger sm" data-act="lp-del" data-uid="${esc(u.uid)}">Supprimer</button><button class="btn ghost sm" data-act="lp-ask" data-uid="">Annuler</button></span></li>`
      : `<li class="lp-r"><span><b>${esc(u.name || "?")}</b> <span class="muted small num">${u.year}${mine(u) ? " · Nabooru" : ""}</span></span><button class="btn ghost sm" data-act="lp-ask" data-uid="${esc(u.uid)}" aria-label="Supprimer le profil ${esc(u.name || "")}">✕</button></li>`).join("")}</ul>`
    : `<p class="muted small">Aucun profil</p>`}
    <button class="btn primary wide" data-act="libra">Me peser</button>`;
}
async function lpDelete(uid) {
  if (!LP || LP.busy) return;
  LP.busy = true; $$("#lpList button").forEach(b => { b.disabled = true; });
  try {
    await LP.ses.remove(uid);
    LP.users = LP.users.filter(u => u.uid !== uid); LP.ask = null;
    if (S.settings.libra?.uid === uid) { delete S.settings.libra; save(); }
    renderLP(); toast("Profil supprimé");
  } catch (e) {
    LP = null; $("#lpList").innerHTML = "";
    if (e.code !== "abort") lbFail(e, "libra-prof");
  } finally { if (LP) LP.busy = false; }
}


/* ---------- Sunday recap (Assiette): Sunday from 4 pm for this week, Monday for last week ---------- */
function renderRecap() {
  const el = $("#weekRecap"); if (!el) return;
  const now = new Date(), dow = now.getDay(), today = TODAY();
  const wk = dow === 0 && now.getHours() >= 16 ? weekKeys(today) : dow === 1 ? weekKeys(addDays(today, -7)) : null;
  if (!wk || S.settings.recapSeen === wk[0] || S.date !== today) { el.hidden = true; return; }
  const sts = wk.map(dayStats), prevSts = weekKeys(addDays(wk[0], -7)).map(dayStats);
  if (!sts.some(s => s.logged)) { el.hidden = true; return; }
  const sc = periodScore(sts, today), pv = periodScore(prevSts, today), prevOk = prevSts.filter(s => s.logged).length >= 2;
  const fvOn = S.settings.fvShow !== false, lvl = s => [s.kOk, s.pOk, s.mOk, fvOn && s.fvOk].filter(Boolean).length;
  const best = [...sts].filter(s => s.k <= today && s.logged).sort((a, b) => lvl(b) - lvl(a) || b.t.p - a.t.p)[0];
  const cnt = (arr, f) => arr.filter(s => s.k < today || s.k === today).filter(f).length;
  const G = [["🍽️", "Calories", s => s.kOk], ["🥚", "Protéines", s => s.pOk], ["👟", "Bouger", s => s.mOk], ["💪", "Renfo", s => s.renfo], ...(fvOn ? [["🥦", "Fruits et lég.", s => s.fvOk]] : [])];
  const rows = G.map(([i, l, f]) => { const a = cnt(sts, f), b = cnt(prevSts, f); return { i, l, a, d: a - b }; });
  const low = rows.filter(r => r.l !== "Renfo").sort((a, b) => a.a - b.a)[0], renfo = rows.find(r => r.l === "Renfo");
  const next = renfo.a < 3 ? `faire ${renfo.a < 2 ? "2 à 3" : "3"} séances de renfo` : `viser ${Math.min(7, low.a + 2)} jours pour « ${low.l.toLowerCase()} »`;
  el.hidden = false;
  el.innerHTML = `<div class="card-h"><h2>🗓️ Bilan de ta semaine</h2><button class="close" data-act="recap-close" aria-label="Fermer le bilan">✕</button></div>
    <div class="hhero"><div class="hh-ring">${scoreRing(sc.pct, sc.n)}</div><div class="hh-t"><b>${cheer(sc.pct)}</b>
      <span class="muted small">${sc.ok} objectifs atteints sur ${sc.of}</span>
      ${prevOk ? (d => `<span class="hh-d ${d > 0 ? "up" : d < 0 ? "down" : ""}">${goalDiff(d, "la semaine d'avant")}</span>`)(sc.ok - pv.ok) : ""}</div></div>
    <div class="rc-rows"><div class="rc-r rc-hd"><span></span><span>jours</span><span>${prevOk ? "vs avant" : ""}</span></div>${rows.map(r => `<div class="rc-r"><span>${r.i} ${r.l}</span><b class="num">${r.a}<small>/${r.l === "Renfo" ? 3 : 7}</small></b><span class="rc-d ${r.d > 0 ? "up" : r.d < 0 ? "down" : ""}">${!prevOk ? "" : r.d > 0 ? "▲ " + r.d : r.d < 0 ? "▼ " + -r.d : "="}</span></div>`).join("")}</div>
    ${best ? `<p class="small">🏅 Meilleur jour : <b>${esc(dateOf(best.k).toLocaleDateString("fr-FR", { weekday: "long" }))}</b> (${lvl(best)}/${fvOn ? 4 : 3} objectifs${perfect(best) ? ", journée parfaite ★" : ""})</p>` : ""}
    <p class="hh-msg">🎯 Pour la semaine prochaine : <b>${esc(next)}</b>.</p>
    <button class="btn sm" data-act="recap-open" data-k="${wk[0]}">Voir le détail</button>`;
}

/* ---------- reminders: a website can't ring at a set time by itself, so they are recurring Google Agenda events ---------- */
const REMS = [
  ["pdj", "☕ Noter mon petit-déj", "08:30", "FREQ=DAILY", "Note ton petit-déjeuner dans Nabooru."],
  ["dej", "🥗 Noter mon déjeuner", "13:30", "FREQ=DAILY", "Note ton déjeuner dans Nabooru."],
  ["diner", "🍲 Noter mon dîner", "20:30", "FREQ=DAILY", "Note ton dîner dans Nabooru, et regarde tes protéines du jour."],
  ["renfo", "💪 Mini-séance renfo", "18:30", "FREQ=WEEKLY;BYDAY=MO,WE,FR", "10 minutes de renfo : ouvre Nabooru → Activités. Lundi, mercredi, vendredi."],
  ["pesee", "⚖️ Me peser", "08:00", "FREQ=WEEKLY;BYDAY=MO", "Pesée du lundi matin : Nabooru → Profil → Mon poids aujourd'hui."],
];
let remOpen = false;
function renderReminders() {
  const el = $("#remCard"); if (!el) return;
  const t = S.settings.remTimes || {}, off = S.settings.remOff || {};
  const nOn = REMS.filter(([id]) => !off[id]).length;
  const freq = rule => /WEEKLY;BYDAY=MO,WE,FR/.test(rule) ? "lun., mer., ven." : /BYDAY=MO$/.test(rule) ? "le lundi" : "";
  const SHORT = { pdj: "Petit-déjeuner", dej: "Déjeuner", diner: "Dîner", renfo: "Renfo", pesee: "Pesée" };
  const row = ([id, l, def, rule]) => { const ic0 = l.split(" ")[0], f = freq(rule);
    return `<div class="rem ${off[id] ? "off" : ""}"><span class="rem-i" aria-hidden="true">${ic0}</span>
      <span class="rem-t"><b>${SHORT[id]}</b>${f ? `<span class="muted small">${f}</span>` : ""}</span>
      <input type="time" value="${esc(t[id] || def)}" data-rem="${id}" aria-label="Heure : ${SHORT[id]}">
      <label class="switch sw-only"><input type="checkbox" data-remon="${id}" ${off[id] ? "" : "checked"} aria-label="Rappel : ${SHORT[id]}"><span></span></label></div>`; };
  const cal = REMS.filter(([id]) => !off[id]);
  el.innerHTML = `<details class="rem-d" ${remOpen ? "open" : ""}><summary><span><span class="rem-h">${ic("bell")}Rappels${helpQ("rem")}</span><span class="muted small">${nOn ? `${nOn} sur 5 activé${nOn > 1 ? "s" : ""}` : "Tous coupés"}</span></span><span class="chev" aria-hidden="true">▾</span></summary>
    <h3 class="rem-g">Repas</h3>
    <div class="rems">${REMS.slice(0, 3).map(row).join("")}</div>
    <h3 class="rem-g">Sport et suivi</h3>
    <div class="rems">${REMS.slice(3).map(row).join("")}</div>
    ${cal.length ? `<h3 class="rem-g">Sonnerie Google Agenda${helpQ("remcal")}</h3>
    <div class="chips rem-cals">${cal.map(([id]) => `<button class="chip sm" data-act="rem-add" data-id="${id}">${ic("cal")}${SHORT[id]}</button>`).join("")}</div>` : ""}</details>`;
  const d = el.querySelector("details"); d.ontoggle = () => { remOpen = d.open; };
  el.onchange = e => {
    const i = e.target.closest("[data-rem]"); if (i) { S.settings.remTimes = { ...(S.settings.remTimes || {}), [i.dataset.rem]: i.value }; save(); renderMealNudge(); }
    const o = e.target.closest("[data-remon]"); if (o) { const x = { ...(S.settings.remOff || {}) }; if (o.checked) delete x[o.dataset.remon]; else x[o.dataset.remon] = 1; S.settings.remOff = x; save(); renderReminders(); renderMealNudge(); }
  };
}
let REM_MEALCAL = false;
function remLink(id) {
  const [, l, def, rule, details] = REMS.find(r => r[0] === id), hm = ((S.settings.remTimes || {})[id] || def).split(":");
  // first occurrence: from tomorrow, the first day that matches the rule (local time zone of the phone)
  const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"], by = (rule.match(/BYDAY=([A-Z,]+)/) || [])[1]?.split(",");
  let k0 = addDays(TODAY(), 1); while (by && !by.includes(DAYS[dateOf(k0).getDay()])) k0 = addDays(k0, 1);
  const d = dateOf(k0), p = n => String(n).padStart(2, "0");
  const start = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(+hm[0])}${p(+hm[1])}00`;
  const e = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +hm[0], +hm[1] + 5);
  const end = `${e.getFullYear()}${p(e.getMonth() + 1)}${p(e.getDate())}T${p(e.getHours())}${p(e.getMinutes())}00`;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
  const q = new URLSearchParams({ action: "TEMPLATE", text: l.replace(/^\S+\s/, "") + " · Nabooru", details: details + "\nhttps://helene-b17.github.io/coach-recompo/", dates: `${start}/${end}`, ctz: tz, recur: "RRULE:" + rule });
  return "https://calendar.google.com/calendar/render?" + q.toString();
}
/* ---------- badges & celebrations ---------- */
// All computed from the history, so they survive a restore. S.settings.badges keeps the date each was first seen.
function badgeList() {
  const keys = Object.keys(S.days).filter(k => k <= TODAY()).sort(), sts = keys.map(dayStats).filter(s => s.logged || s.mins);
  const logged = sts.filter(s => s.logged), count = f => sts.filter(f).length;
  // longest run of consecutive logged days
  let run = 0, best = 0, prev = null;
  for (const s of logged) { run = prev && addDays(prev, 1) === s.k ? run + 1 : 1; best = Math.max(best, run); prev = s.k; }
  // per ISO week: renfo days, active minutes, score
  const weeks = {};
  for (const s of sts) { const w = weekKeys(s.k)[0], o = weeks[w] || (weeks[w] = { renfo: 0, min: 0 }); if (s.renfo) o.renfo++; o.min += s.mins; }
  const wk = Object.values(weeks), weekScores = Object.keys(weeks).filter(w => addDays(w, 6) < TODAY()).map(w => periodScore(weekKeys(w).map(dayStats), TODAY()));
  const nMeas = Object.keys(S.measures).length, nDish = Object.values(S.foods).filter(f => f.ings?.length).length;
  // longest run of days in the calorie target
  let kRun = 0, kBest = 0, kPrev = null;
  for (const s of logged) { kRun = s.kOk ? (kPrev && addDays(kPrev, 1) === s.k ? kRun + 1 : 1) : 0; if (s.kOk) kPrev = s.k; kBest = Math.max(kBest, kRun); }
  const sumMeal = (s, m) => s.d.entries.filter(e => e.meal === m).reduce((a, e) => a + e.p * e.qty, 0);
  const has = (s, m) => s.d.entries.some(e => e.meal === m);
  const waterGoal = S.settings.waterGoal || 8, totMin = sts.reduce((a, s) => a + s.mins, 0);
  const burnt = sts.reduce((a, s) => a + s.d.acts.reduce((b, x) => b + num(x.kcal), 0), 0);
  const foods = new Set(); for (const s of logged) for (const e of s.d.entries) foods.add(lc(e.name));
  // weekends with activity on both days
  const wkEnds = Object.keys(weeks).filter(w => { const [sa, su] = [addDays(w, 5), addDays(w, 6)]; return (S.days[sa]?.acts || []).length && (S.days[su]?.acts || []).length; }).length;
  const B = (id, icon, name, desc, cur, goal) => ({ id, icon, name, desc, cur: Math.min(cur, goal), goal, got: cur >= goal });
  return [
    B("first", "🌱", "Premier pas", "Noter ta première journée", logged.length, 1),
    B("streak7", "🔥", "Une semaine", "7 jours notés d'affilée", best, 7),
    B("streak30", "🌋", "Un mois", "30 jours notés d'affilée", best, 30),
    B("perfect1", "⭐", "Journée parfaite", "Calories, protéines et 30 min de mouvement le même jour", count(perfect), 1),
    B("perfect10", "🌟", "Dix étoiles", "10 journées parfaites", count(perfect), 10),
    B("prot10", "🥚", "Protéinée", "Protéines atteintes 10 jours", count(s => s.pOk), 10),
    B("prot50", "🦾", "Pro des protéines", "Protéines atteintes 50 jours", count(s => s.pOk), 50),
    B("renfo3", "💪", "Semaine musclée", "3 jours de renfo dans la même semaine", Math.max(0, ...wk.map(w => w.renfo)), 3),
    B("renfo4w", "🏋️‍♀️", "Régulière", "4 semaines avec 3 jours de renfo", wk.filter(w => w.renfo >= 3).length, 4),
    B("move150", "👟", "150 minutes", "150 min d'activité dans la semaine (repère OMS)", Math.max(0, ...wk.map(w => w.min)), 150),
    B("fv7", "🥦", "Arc-en-ciel", "5 fruits et légumes, 7 jours", count(s => s.fvOk), 7),
    B("week80", "🏆", "Semaine en or", "Une semaine terminée à 80 % des objectifs ou plus", Math.max(0, ...weekScores.map(x => Math.round(x.pct))), 80),
    B("chef", "👩‍🍳", "Cheffe", "10 plats avec leurs ingrédients", nDish, 10),
    B("measure", "📏", "Suivi du corps", "4 mesures notées", nMeas, 4),
    B("streak14", "⚡", "Deux semaines", "14 jours notés d'affilée", best, 14),
    B("days100", "💯", "Centenaire", "100 jours notés au total", logged.length, 100),
    B("kcal7", "🎯", "Dans le mille", "Calories dans la cible 7 jours d'affilée", kBest, 7),
    B("pdj20", "🥣", "Petit-déj protéiné", "Au moins 20 g de protéines au petit-déj, 10 fois", count(s => sumMeal(s, "pdj") >= 20), 10),
    B("meals30", "🗓️", "Journées complètes", "Petit-déj, déjeuner et dîner notés, 30 jours", count(s => has(s, "pdj") && has(s, "dej") && has(s, "diner")), 30),
    B("water7", "💧", "Bien hydratée", `Objectif d'eau (${waterGoal} verres) atteint 7 jours`, count(s => (s.d.water || 0) >= waterGoal), 7),
    B("fv30", "🌈", "Arc-en-ciel+", "5 fruits et légumes, 30 jours", count(s => s.fvOk), 30),
    B("min1000", "🏃‍♀️", "1 000 minutes", "1 000 minutes d'activité au total", totMin, 1000),
    B("burn5000", "⚙️", "Moteur allumé", "5 000 kcal dépensées en activité au total", Math.round(burnt), 5000),
    B("renfo25", "🏅", "Renfo x25", "25 jours avec une séance de renfo", count(s => s.renfo), 25),
    B("weekend4", "🌤️", "Week-ends actifs", "4 week-ends où tu bouges samedi et dimanche", wkEnds, 4),
    B("variety50", "🧺", "Exploratrice", "50 aliments ou plats différents notés", foods.size, 50),
  ];
}
let badgesAll = false;
function renderBadges() {
  const el = $("#histBadges"); if (!el) return;
  const list = badgeList(), got = list.filter(b => b.got).length, seen = S.settings.badges || {};
  // by default: the last badges won, then the ones started (closest to done first); the rest folded
  const when = b => /^\d{4}-/.test(seen[b.id] || "") ? seen[b.id] : "";
  const recent = list.filter(b => b.got).sort((a, b) => when(b).localeCompare(when(a))).slice(0, 3);
  const started = list.filter(b => !b.got && b.cur > 0).sort((a, b) => b.cur / b.goal - a.cur / a.goal);
  const top = [...recent, ...started], rest = list.filter(b => !top.includes(b));
  const tile = b => `<button class="badge ${b.got ? "got" : ""}" data-act="badge" data-id="${b.id}" aria-label="${esc(b.name)} : ${esc(b.desc)}${b.got ? ", obtenu" : `, ${b.cur} sur ${b.goal}`}">
      <span class="bd-i">${b.icon}</span><b>${esc(b.name)}</b>
      ${b.got ? `<span class="muted small">${/^\d{4}-/.test(seen[b.id] || "") ? esc(dateOf(seen[b.id]).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })) : "obtenu"}</span>` : `<span class="bd-p"><i style="width:${b.cur / b.goal * 100}%"></i></span>`}</button>`;
  el.innerHTML = `<details class="fold" data-fold="badges" ${FOLD.badges ? "open" : ""}><summary><span><h2>Badges</h2><span class="muted small">${got} sur ${list.length}${recent[0] ? ` · dernier : ${recent[0].icon} ${esc(recent[0].name)}` : ""}</span></span><span class="chev" aria-hidden="true">▾</span></summary>
    ${top.length ? `<div class="badges">${top.map(tile).join("")}</div>` : `<p class="muted small">Note tes repas et tes activités : tes premiers badges apparaîtront ici.</p>`}
    ${rest.length ? `<details class="bd-more" ${badgesAll ? "open" : ""}><summary>${badgesAll ? "Masquer" : "Voir"} les ${rest.length} autres badges</summary><div class="badges">${rest.map(tile).join("")}</div></details>` : ""}</details>`;
  const det = el.querySelector(".bd-more"); if (det) det.ontoggle = () => { badgesAll = det.open; det.querySelector("summary").textContent = `${det.open ? "Masquer" : "Voir"} les ${rest.length} autres badges`; };
}
// confetti, unless the phone asks for less motion
function confetti() {
  // reduced motion: a star that simply fades in and out, no flying pieces
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { const s = document.createElement("div"); s.className = "cele-star"; s.innerHTML = STAR_SVG; document.body.appendChild(s); setTimeout(() => s.remove(), 1600); return; }
  const cv = document.createElement("canvas"), dpr = devicePixelRatio || 1;
  cv.className = "confetti"; cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; document.body.appendChild(cv);
  const c = cv.getContext("2d"), cs = getComputedStyle(document.documentElement);
  const cols = ["--accent", "--prot", "--carb", "--fat", "--move", "--ok"].map(v => cs.getPropertyValue(v).trim() || "#0E7A70");
  const P = Array.from({ length: 110 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .35, vx: (Math.random() - .5) * 11, vy: -Math.random() * 12 - 4, r: Math.random() * 6.28, vr: (Math.random() - .5) * .3, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, col: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  const step = t => {
    const dt = t - t0; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of P) { p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.globalAlpha = Math.max(0, 1 - dt / 2200); c.fillStyle = p.col; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); c.restore(); }
    if (dt < 2200) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}
// After a change: celebrate goals reached today and new badges (once each). The first run only records.
function celebrate() {
  if (S.loadFailed) return;
  const first = !S.settings.badges, seen = { ...(S.settings.badges || {}) }, fresh = [];
  for (const b of badgeList()) if (b.got && !seen[b.id]) { seen[b.id] = first ? "avant" : TODAY(); fresh.push(b); }
  // the day on screen counts too (yesterday filled in this morning), as long as it is one of the last 3 days
  const ck = S.date <= TODAY() && S.date >= addDays(TODAY(), -2) ? S.date : TODAY();
  const st = dayStats(ck), d = S.days[ck], msgs = [];
  if (d && st.logged) {
    const done = d.cele || {}, goals = [["p", st.t.p >= st.tg.p, "Objectif protéines atteint 🥚"], ["fv", S.settings.fvShow !== false && st.fvOk, "5 fruits et légumes 🥦"], ["perfect", perfect(st), "Journée parfaite ★"]];
    for (const [k, ok, m] of goals) if (ok && !done[k]) { done[k] = 1; msgs.push(m); }
    if (msgs.length) d.cele = done;
  }
  if (fresh.length || msgs.length || first) { S.settings.badges = seen; save(); }
  if (first || S.celeQuiet) return;
  const cheer = fresh.length ? `🏅 Nouveau badge : ${fresh.map(b => b.name).join(", ")}` : msgs.length ? "🎉 " + msgs.at(-1) : "";
  if (!cheer) return;
  // an "Annuler" on screen stays reachable: the good news waits its turn
  if (toastFn) toastNext = cheer; else { confetti(); toast(cheer); }
}
/* ---------- render: profile ---------- */
let editingInbody = false;
const IB_FIELDS = [["date", "Date du bilan", "date"], ["poids", "Poids (kg)"], ["tgc", "Masse grasse (%)"], ["mg", "Masse grasse (kg)"], ["mms", "Muscle MMS (kg)"], ["visc", "Graisse viscérale (niveau)"], ["bmr", "Métabolisme de base (kcal)"], ["eau", "Eau corporelle (L)"], ["score", "Score InBody"]];
// the starting body report (InBody or similar), second tab of "Mon profil"
function ibHtml() {
  const ib = S.settings.inbody;
  if (!ib || editingInbody) return `<span class="label pf-ibh">Bilan InBody ou équivalent${helpQ("inbody")}</span>
    <div class="form-grid">${IB_FIELDS.map(([k, lab, type]) => `<div class="field"><label for="ib_${k}">${lab}</label><input type="${type || "number"}" id="ib_${k}" ${type ? "" : 'step="0.1" inputmode="decimal"'} value="${esc(ib?.[k] ?? "")}"></div>`).join("")}</div>
    <div class="row"><button class="btn primary" data-act="ib-save">Enregistrer le bilan</button>${ib ? `<button class="btn ghost" data-act="ib-cancel">Annuler</button>` : ""}</div>`;
  const stat = (lab, val, st, cls) => `<div class="stat"><span class="label">${lab}</span><b class="num">${val}</b>${st ? `<span class="st ${cls}">${st}</span>` : ""}</div>`;
  return `<span class="label pf-ibh">Bilan du ${esc(ib.date ? fmtDate(ib.date) : "–")}${ib.score ? ` · score ${esc(ib.score)}/100` : ""}${helpQ("start")}</span>
    <div class="stats">
      ${stat("Poids", esc(fr(num(ib.poids))) + " kg")}
      ${ib.tgc ? stat("Masse grasse", esc(fr(num(ib.tgc))) + " %", ib.tgc > 32 ? "élevée" : ib.tgc > 28 ? "un peu haute" : "dans la norme", ib.tgc > 28 ? "hi" : "ok") : ""}
      ${ib.mms ? stat("Muscle (MMS)", esc(fr(num(ib.mms))) + " kg") : ""}
      ${ib.visc ? stat("Graisse viscérale", "niveau " + esc(ib.visc), ib.visc >= 10 ? "limite haute" : "correcte", ib.visc >= 10 ? "hi" : "ok") : ""}
      ${ib.bmr ? stat("Métabolisme de base", esc(ib.bmr) + " kcal") : ""}
      ${ib.eau ? stat("Eau corporelle", esc(fr(num(ib.eau))) + " L") : ""}
    </div>
    <button class="btn ghost sm" data-act="ib-edit" style="justify-self:start">Modifier le bilan</button>`;
}
function renderProfile() {
  renderProf();
  const tg = targets(day());
  renderWeightCard(); renderReminders();
  $("#keyStatus").textContent = S.settings.apiKey ? "Clé enregistrée sur ce téléphone." : "Pas encore de clé : les fonctions Claude sont désactivées.";
  // localStorage holds about 5 million characters per site in Chrome; photos take most of it
  const used = (() => { try { return (localStorage.getItem(LS_KEY) || "").length; } catch { return 0; } })(), pct = Math.min(100, used / 5e6 * 100);
  const nPh = Object.values(S.foods).filter(f => f.photo).length;
  $("#backupSum").textContent = S.lastBackup ? "Dernière : " + fmtDate(S.lastBackup) : "Aucune sauvegarde pour l'instant";

  $("#backupStatus").innerHTML = `${esc(S.lastBackup ? "Dernière sauvegarde : " + fmtDate(S.lastBackup) : "Aucune sauvegarde pour l'instant.")}
    <div class="store"><div class="bar mini"><i style="width:${pct.toFixed(1)}%;background:${pct > 80 ? "var(--danger)" : pct > 60 ? "var(--warn)" : "var(--ok)"}"></i></div>
    <span class="small">Espace utilisé : <b class="num">${pct < 1 ? "moins de 1" : Math.round(pct)} %</b>${nPh ? ` · ${nPh} photo${nPh > 1 ? "s" : ""} de plats, rangées à part` : ""}${pct > 60 ? " · pense à exporter tes données" : ""}</span></div>`;
}
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const pick = S.settings.theme || "light";
  const t = pick === "auto" ? (darkQuery.matches ? "dark" : "light") : pick;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0D1615" : "#0E7A70");
  $$("#themeChips .chip").forEach(c => c.setAttribute("aria-pressed", String(c.dataset.themePick === pick)));
}
darkQuery.addEventListener("change", applyTheme);
function fillSettings() {
  const s = S.settings, set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v ?? ""; };
  set("#wGoal", s.waterGoal); set("#wMl", s.waterMl); $("#wShow").checked = s.waterShow !== false; renderWaterSettings(); renderFvSettings(); set("#sPrefs", s.prefs);
  set("#sKey", s.apiKey);
}
function renderWaterSettings() {
  const s = S.settings, ml = s.waterMl || 250;
  $("#wOpts").hidden = $("#wMlChips").hidden = s.waterShow === false;
  $$("#wMlChips .chip").forEach(c => c.setAttribute("aria-pressed", String(num(c.dataset.ml) === ml)));
  $("#wSum").textContent = s.waterShow === false ? "Masqué sur l'Assiette." : "";
}
function renderFvSettings() {
  const s = S.settings;
  $("#fvShow").checked = s.fvShow !== false; $("#fvGoal").value = s.fvGoal || 5; $("#fvOpts").hidden = s.fvShow === false;
  $("#fvSum").textContent = s.fvShow === false ? "Masqué sur l'Assiette." : "";
}
function saveFv() {
  const s = S.settings; s.fvShow = $("#fvShow").checked; s.fvGoal = Math.min(15, Math.max(1, r0(num($("#fvGoal").value, s.fvGoal))));
  save(); renderFvSettings(); renderFv(); renderWeek();
}
function saveWater() {
  const s = S.settings;
  s.waterShow = $("#wShow").checked;
  s.waterGoal = Math.min(20, Math.max(1, r0(num($("#wGoal").value, s.waterGoal))));
  s.waterMl = Math.min(1000, Math.max(50, r0(num($("#wMl").value, s.waterMl))));
  save(); renderWaterSettings(); renderWater();
}
function renderBanner() {
  const b = $("#backupBanner"), nDays = Object.keys(S.days).length;
  let msg = "";
  if (S.loadFailed) { b.hidden = false; b.className = "card banner alert"; b.innerHTML = `<p class="small"><b>⚠️ Tes données enregistrées n'ont pas pu être lues.</b> Pour ne rien écraser, l'app n'enregistre plus rien pour l'instant (une copie a été gardée). Restaure ta dernière sauvegarde : Profil → Sauvegarde → Restaurer un fichier.</p><div><button class="btn sm" data-act="goto-profil">Ouvrir la sauvegarde</button></div>`; return; }
  if (S.saveFailed) { b.hidden = false; b.className = "card banner alert"; b.innerHTML = `<p class="small"><b>⚠️ Mémoire du téléphone pleine pour l'app : tes derniers changements ne sont pas enregistrés.</b> Fais tout de suite « Tout exporter », puis retire des photos de plats ou supprime d'anciens plats.</p><div><button class="btn sm" data-act="exp-all">⬇️ Tout exporter</button></div>`; return; }
  b.className = "banner-pill";
  if (!S.settings.inbody && !S.settings.prof) msg = "👋 Remplis ton profil";
  else if (nDays >= 3 && (!S.lastBackup || (Date.now() - dateOf(S.lastBackup)) / 864e5 > 14)) msg = "💾 Pense à sauvegarder";
  b.hidden = !msg;
  b.innerHTML = msg ? `<button class="pastille" data-act="goto-profil">${msg}<span aria-hidden="true">›</span></button>` : "";
}
/* ---------- my profile: a few plain questions, the needs are computed from them ---------- */
const PF_GOALS = [["perte", "Perdre du gras", 300], ["recompo", "Affiner, garder le muscle", 100], ["maintien", "Garder mon poids", 0]];
const PF_ACTS = [["assise", "Assise la plupart du temps", 1.25], ["peu", "Un peu active", 1.4], ["active", "Debout, active", 1.55]];
let PF = null, PTAB = "moi";
// Mifflin-St Jeor resting metabolism, unless an InBody report gave it
const pfBmr = p => r0(10 * num(S.settings.weight, 60) + 6.25 * num(p.h, 165) - 5 * num(p.age, 40) + (p.sex === "h" ? 5 : -161));
function renderProf() {
  const el = $("#profCard"); if (!el) return;
  const s = S.settings; PF ||= { sex: "f", age: "", h: "", goal: "recompo", act: "peu", ...(s.prof || {}) };
  const tg = targets(day());
  const seg = (k, opts) => `<div class="seg pf-seg" role="group">${opts.map(([v, l]) => `<button data-act="prof-pick" data-k="${k}" data-v="${v}" aria-pressed="${PF[k] === v}">${esc(l)}</button>`).join("")}</div>`;
  const open = !!FOLD.prof; // folded by default: set once, rarely changed
  const tab = (t, l) => `<button data-act="prof-tab" data-t="${t}" aria-pressed="${PTAB === t}"><b>${l}</b></button>`;
  const fld = (id, lab, v, st, min, max) => `<div class="field"><label for="${id}">${lab}</label><input type="number" id="${id}" step="${st}" min="${min}" max="${max}" inputmode="decimal" value="${esc(v ?? "")}"></div>`;
  const c = cible();
  const body = PTAB === "bilan" ? ibHtml()
    : PTAB === "obj" ? `<div class="pf-grp"><span class="label">Mon objectif</span>${seg("goal", PF_GOALS)}</div>
      <div class="pf-grp"><span class="label">Au quotidien, hors sport</span>${seg("act", PF_ACTS)}</div>
      ${s.prof ? `<div class="pf-res"><span>Mes besoins</span><b class="num">${tg.base} kcal · ${tg.p} g de protéines</b>${helpQ("needs")}</div>`
        : `<button class="btn primary wide" data-act="prof-save">Calculer mes besoins</button>`}
      <div class="pf-grp"><span class="label">Ma recomposition${helpQ("cible")}</span>
        <div class="form-grid">${fld("pcMg", "Gras à perdre (kg)", c.mg, 0.1, 0, 60)}${fld("pcMu", "Muscle à gagner (kg)", c.muscle, 0.1, 0, 30)}</div></div>
      <details class="bd-more pf-fine" data-fold="pfine" ${FOLD.pfine ? "open" : ""}><summary>Réglages fins</summary>
        <div class="form-grid">${fld("sProt", "Protéines (g par kg)", s.protPerKg, 0.1, 0.8, 3)}${fld("sFat", "Lipides (% des kcal)", s.fatPct, 1, 15, 50)}</div>
        <div class="row pf-sport"><label class="switch"><input type="checkbox" id="sSport" ${s.sportOn !== false ? "checked" : ""}><span>Mon sport augmente mes calories du jour</span></label>${helpQ("sport")}</div>
        ${s.sportOn !== false ? `<div class="form-grid">${fld("sAct", "Part du sport comptée (%)", s.actShare, 5, 0, 100)}</div>` : ""}
      </details>`
    : `${seg("sex", [["f", "Femme"], ["h", "Homme"]])}
      <div class="form-grid"><div class="field"><label for="pfAge">Âge</label><input type="number" id="pfAge" inputmode="numeric" min="14" max="99" value="${esc(PF.age)}" placeholder="40"></div>
        <div class="field"><label for="pfH">Taille (cm)</label><input type="number" id="pfH" inputmode="numeric" min="120" max="220" value="${esc(PF.h)}" placeholder="165"></div></div>
      <button class="btn primary wide" data-act="prof-save">${s.prof ? "Enregistrer" : "Calculer mes besoins"}</button>`;
  el.innerHTML = `<details class="fold" data-fold="prof" ${open ? "open" : ""}><summary><span><h2>Mon profil${helpQ("prof")}</h2><span class="muted small num">${s.prof ? `${tg.base} kcal · ${tg.p} g de protéines par jour` : "À remplir"}</span></span><span class="chev" aria-hidden="true">▾</span></summary>
    <div class="seg two three pf-tabs" role="group" aria-label="Partie du profil">${tab("moi", "Moi")}${tab("bilan", "Bilan")}${tab("obj", "Objectifs")}</div>
    <div class="pf-body">${body}</div></details>`;
  if (PTAB === "moi") {
    $("#pfAge").oninput = e => { PF.age = e.target.value; };
    $("#pfH").oninput = e => { PF.h = e.target.value; };
  }
  if (PTAB === "obj") {
    const setC = () => { S.settings.cible = { mg: r1(num($("#pcMg").value)), muscle: r1(num($("#pcMu").value)) }; save(); };
    $("#pcMg").onchange = $("#pcMu").onchange = setC;
    const fine = (id, k, lo, hi) => { $(id).onchange = e => { const v = num(e.target.value, NaN); if (!(v >= lo && v <= hi)) { e.target.value = s[k]; return toast("Valeur hors limites"); } s[k] = v; save(); renderAll(); }; };
    fine("#sProt", "protPerKg", 0.8, 3); fine("#sFat", "fatPct", 15, 50); if ($("#sAct")) fine("#sAct", "actShare", 0, 100);
    $("#sSport").onchange = e => { s.sportOn = e.target.checked; save(); renderAll(); };
  }
}
// fat to lose and muscle to gain (kg, both positive); older saves kept them in the InBody report
const cible = () => { const s = S.settings, ib = s.inbody || {}; return s.cible || { mg: ib.cibleMg ? Math.abs(num(ib.cibleMg)) : "", muscle: ib.cibleMuscle ? Math.abs(num(ib.cibleMuscle)) : "" }; };
// goal and activity apply at once once the profile is filled in
function profPick(k, v) {
  PF[k] = v; const s = S.settings;
  if (s.prof && (k === "goal" || k === "act")) {
    s.prof = { ...s.prof, [k]: v };
    if (k === "act") s.factor = PF_ACTS.find(x => x[0] === v)[2]; else s.deficit = PF_GOALS.find(x => x[0] === v)[2];
    save(); return renderAll();
  }
  renderProf();
}
function saveProf() {
  const s = S.settings, age = r0(num(PF.age)), h = r0(num(PF.h)), lastW = measureSeries().filter(m => num(m.poids) > 0).at(-1);
  if (lastW) s.weight = num(lastW.poids);
  const miss = (msg, id) => { toast(msg); PTAB = "moi"; FOLD.prof = true; renderProf(); $(id)?.focus(); };
  if (!(age >= 14 && age <= 99)) return miss("Indique ton âge.", "#pfAge");
  if (!(h >= 120 && h <= 220)) return miss("Indique ta taille en cm.", "#pfH");
  s.prof = { sex: PF.sex, age, h, goal: PF.goal, act: PF.act };
  s.bmr = s.inbody?.bmr ? num(s.inbody.bmr) : pfBmr(s.prof);
  s.factor = PF_ACTS.find(x => x[0] === PF.act)[2]; s.deficit = PF_GOALS.find(x => x[0] === PF.goal)[2];
  save(); renderAll(); fillSettings();
  const tg = targets(day()); toast(`Tes besoins : ${tg.base} kcal · ${tg.p} g de protéines par jour`);
}
/* ---------- render: dishes tab ---------- */
const DS = { q: "", cat: null, sort: "recent" };
// most recent of: last day the dish was eaten, day it was created (new dishes keep "created"; older ids start with the time)
function dishLastUse() {
  const last = {};
  for (const [k, d] of Object.entries(S.days)) for (const e of d.entries || []) { const n = e.name.toLowerCase(), t = dateOf(k).getTime(); if (!(last[n] >= t)) last[n] = t; }
  return last;
}
function dishRecency(id, f, last) {
  const fromId = /^d[0-9a-z]{8}/.test(id) ? parseInt(id.slice(1, 9), 36) : 0;
  return Math.max(last[f.name.toLowerCase()] || 0, f.created || 0, fromId > 1.5e12 && fromId < 4e12 ? fromId : 0);
}
// dish types that suit each meal: shown first when choosing a dish for that meal
const MEAL_TYPES = { pdj: ["pdj"], gouter: ["gouter"], dej: ["repas", "entree", "dessert"], diner: ["repas", "entree", "dessert"] };
const fitsMeal = (f, meal) => typesOf(f).some(t => (MEAL_TYPES[meal] || []).includes(t));
function sortDishesFor(entries, meal) {
  const last = dishLastUse();
  return entries.map(([id, f]) => ({ id, f, fit: meal && fitsMeal(f, meal) ? 1 : 0, r: dishRecency(id, f, last) }))
    .sort((a, b) => b.fit - a.fit || b.r - a.r || a.f.name.localeCompare(b.f.name)).map(x => [x.id, x.f]);
}
function dishUsage() {
  const n = {};
  for (const d of Object.values(S.days)) for (const e of d.entries || []) { const k = e.name.toLowerCase(); n[k] = (n[k] || 0) + 1; }
  return n;
}
// categories of dishes (tags: a dish can be in several). The base ones (name and emoji can be changed), then yours.
const BASE_TYPES = [["pdj", "Petit-déj", "🥣", "pdj"], ["repas", "Plat", "🍽️", null], ["entree", "Entrée", "🥗", null], ["dessert", "Dessert", "🍰", null], ["gouter", "Goûter", "🍪", "gouter"]];
function dishTypes() {
  const e = S.settings.catEdit || {};
  return [...BASE_TYPES.map(([t, l, i, m]) => [t, e[t]?.name || l, e[t]?.emoji || i, m]), ...(S.settings.cats || []).map(c => [c.id, c.name, c.emoji, null])];
}
const dishType = t => dishTypes().find(x => x[0] === t);
// "Protéiné" fills itself: the dishes with at least 20 g of protein per portion
const PROT_MIN = 20;
const protCat = () => { const e = (S.settings.catEdit || {}).prot; return ["prot", e?.name || "Protéiné", e?.emoji || "💪", null]; };
const catTiles = () => { const t = dishTypes(); return [...t.slice(0, BASE_TYPES.length), protCat(), ...t.slice(BASE_TYPES.length)]; };
const isMyCat = c => (S.settings.cats || []).some(x => x.id === c);
const inCat = (f, c) => c === "all" ? true : c === "fav" ? isFavF(f.name) : c === "none" ? !typesOf(f).length : c === "prot" ? num(f.p) >= PROT_MIN : typesOf(f).includes(c);
const catInfo = c => c === "all" ? ["all", "Tous les plats", "🗂️"] : c === "fav" ? ["fav", "Favoris", "⭐"] : c === "none" ? ["none", "Non classés", "❔"] : catTiles().find(x => x[0] === c);
const ctile = (c, n, act, unit = "plat") => `<button class="ctile" data-act="${act}" data-c="${esc(c[0])}"><span class="ce" aria-hidden="true">${esc(c[2])}</span><span class="cn">${esc(c[1])}</span>${n === null ? "" : `<small class="num">${n} ${unit}${n > 1 ? "s" : ""}</small>`}</button>`;
const catHead = (c, back, extra = "", info = catInfo) => { const ci = info(c); return `<div class="dcat-h"><button class="icobtn" data-act="${back}" data-c="" aria-label="Toutes les catégories" title="Catégories">${BACK_SVG}</button><span class="dcat-t"><span aria-hidden="true">${esc(ci[2])}</span> ${esc(ci[1])}</span>${extra}</div>`; };
const firstGlyph = v => { v = String(v || "").trim(); if (!v) return ""; try { return [...new Intl.Segmenter("fr", { granularity: "grapheme" }).segment(v)][0].segment; } catch { return [...v][0]; } };
const typesOf = f => (Array.isArray(f.types) ? f.types : f.type ? [f.type] : []).filter(dishType);
// garde-manger status of a dish: null if nothing to say
function pnStatus(f) {
  if (!pantry().length || !f.ings?.length) return null;
  const main = f.ings.filter(it => !(it.unit === "g" && num(it.amount) > 0 && num(it.amount) < 8));
  return main.length ? main.filter(it => !pantryHas(it.name)).length : null;
}
function renderDishes() {
  const use = dishUsage(), q = norm(DS.q.trim());
  const all = Object.entries(S.foods).map(([id, f]) => ({ id, f, n: use[f.name.toLowerCase()] || 0, prod: !!f.ean }));
  if (DS.cat && !catInfo(DS.cat)) DS.cat = null;
  $("#dishFilter").innerHTML = ""; $("#dishFilter").hidden = true;
  const tilesView = !DS.cat && !q;
  $("#mineCard .dfilt").style.display = tilesView ? "none" : "";
  if (tilesView) {
    const cnt = c => all.filter(x => inCat(x.f, c)).length, none = cnt("none");
    $("#dishCatH").innerHTML = "";
    $("#dishList").innerHTML = all.length ? `<div class="ctiles">${[...(all.some(x => isFavF(x.f.name)) ? [catInfo("fav")] : []), ...catTiles(), catInfo("all"), ...(none ? [catInfo("none")] : [])].map(c => ctile(c, cnt(c[0]), "dcat-open")).join("")}
      <button class="ctile new" data-act="dcat-new"><span class="ce" aria-hidden="true">＋</span><span class="cn">Nouvelle catégorie</span></button></div>`
      : `<p class="muted small">Aucun plat pour l'instant. Touche « Créer un plat » : tu peux simplement décrire ta recette ou la prendre en photo, Claude remplit la fiche.</p>`;
    return;
  }
  let list = DS.cat ? all.filter(x => inCat(x.f, DS.cat)) : all;
  if (q) list = list.filter(x => norm(x.f.name).includes(q));
  if (DS.sort === "pn") list.sort((a, b) => (pnStatus(a.f) ?? 99) - (pnStatus(b.f) ?? 99) || a.f.name.localeCompare(b.f.name)); else
  if (DS.sort === "recent") { const last = dishLastUse(); list.sort((a, b) => dishRecency(b.id, b.f, last) - dishRecency(a.id, a.f, last) || a.f.name.localeCompare(b.f.name)); } else
  list.sort(DS.sort === "az" ? (a, b) => a.f.name.localeCompare(b.f.name) : DS.sort === "prot" ? (a, b) => b.f.p - a.f.p : (a, b) => b.n - a.n || a.f.name.localeCompare(b.f.name));
  const total = Object.keys(S.foods).length;
  $("#dishSort").innerHTML = `<span aria-hidden="true">↕</span><select aria-label="Trier les plats">${[["recent", "Récents"], ["used", "Plus utilisés"], ["az", "A → Z"], ["prot", "Protéinés"], ...(pantry().length ? [["pn", "Faisables"]] : [])].map(([k, l]) => `<option value="${k}" ${DS.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  $("#dishSort select").onchange = e => { DS.sort = e.target.value; renderDishes(); };
  const tag = DS.cat && dishType(DS.cat), head = DS.cat ? catHead(DS.cat, "dcat-back", `${tag ? `<button class="icobtn" data-act="dcat-fill" data-c="${esc(DS.cat)}" aria-label="Ranger des plats ici" title="Ranger des plats ici">${PLUS_SVG}</button>` : ""}${catTiles().some(x => x[0] === DS.cat) ? `<button class="icobtn" data-act="dcat-edit" data-c="${esc(DS.cat)}" aria-label="Modifier la catégorie" title="Modifier la catégorie">${GEAR_SVG}</button>` : ""}`) : "";
  $("#dishCatH").innerHTML = head;
  $("#dishList").innerHTML = (list.length ? list.map(({ id, f, n, prod }) => `<div class="drow dish-row" data-act="edit-dish" data-id="${esc(id)}" role="button" tabindex="0">
      ${ph(f.photo) ? `<img class="dthumb" src="${esc(ph(f.photo))}" alt="">` : `<span class="dthumb">${prod ? "🏷️" : dishType(typesOf(f)[0])?.[2] || "🍽️"}</span>`}
      <span class="dtx"><b>${esc(f.name)}</b><span class="muted small">${typesOf(f).length ? typesOf(f).map(t => dishType(t)[1]).join(", ") + " · " : ""}${esc(f.portion)}${prod ? " · produit" : ""}</span>
        <span class="small num"><b>${r0(f.kcal)} kcal</b> · <span style="color:var(--prot);font-weight:700">${r0(f.p)} g protéines</span></span>
        ${DS.sort !== "pn" ? "" : (m => m === null ? "" : `<span class="pn-badge ${m ? "" : "ok"}">${ic("fridge")}${m ? `il manque ${m} ingrédient${m > 1 ? "s" : ""}` : "tu as tout"}</span>`)(pnStatus(f))}</span>
      <span class="drow-r">${foodStar(f.name)}<button class="plus" data-act="dish-to-meal" data-id="${esc(id)}" aria-label="Ajouter ${esc(f.name)} à un repas">+</button></span>
    </div>`).join("")
    : `<p class="muted small">${q ? "Aucun plat ne correspond." : DS.cat === "prot" ? `Aucun plat à ${PROT_MIN} g de protéines ou plus par part.` : "Aucun plat dans cette catégorie."}</p>`);
  // long press on a dish: a small menu, Dupliquer / Supprimer (not on its ⭐ and ＋ buttons)
  longPress("#dishList .dish-row", r => openDishMenu(r.dataset.id), true);
}
function openDishMenu(id) {
  const f = S.foods[id]; if (!f) return;
  openModal(sheet(f.name, `<div class="dmenu">
    <button class="btn big" data-act="dish-dup" data-id="${esc(id)}">${SVG('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>')} Dupliquer</button>
    <button class="btn big danger" data-act="dish-del" data-id="${esc(id)}">${TRASH_SVG} Supprimer</button></div>`));
}
// create or change a category: an emoji (phone keyboard) and a name
function openCatEd(c, food) {
  const ci = c ? (food ? fcatInfo : catInfo)(c) : null;
  openModal(sheet(c ? "Modifier la catégorie" : "Nouvelle catégorie", `<div class="cated">
      <div class="field"><label for="catEmo">Emoji</label><input type="text" id="catEmo" class="cat-emo" value="${esc(ci?.[2] || "")}" placeholder="🍝" autocomplete="off"></div>
      <div class="field"><label for="catName">Nom</label><input type="text" id="catName" value="${esc(ci?.[1] || "")}" placeholder="Ex. Soirs pressés" maxlength="30" autocomplete="off"></div></div>
    <button class="btn primary big" data-act="${food ? "fcat-save" : "cat-save"}" data-c="${esc(c || "")}">${c ? "Enregistrer" : "Créer"}</button>
    ${c && (food ? isMyFCat(c) : isMyCat(c)) ? `<button class="linkbtn danger cat-del" data-act="${food ? "fcat-del" : "cat-del"}" data-c="${esc(c)}">${TRASH_SVG} Supprimer la catégorie</button>` : ""}`));
  $(c ? "#catName" : "#catEmo")?.focus();
}
// tick the dishes of a category
const CF = { c: null, q: "" };
function openCatFill(c) {
  const ci = catInfo(c); if (!ci) return; CF.c = c; CF.q = "";
  openModal(sheet(`Ranger dans ${ci[2]} ${ci[1]}`, `<div id="cfList" class="cflist"></div>`,
    `<label class="asearch">${SVG(MODE_SVG("search"))}<input type="search" id="cfSearch" placeholder="Chercher un plat…" autocomplete="off" aria-label="Chercher un plat"></label>`,
    `<button class="btn primary big" data-act="close">OK</button>`), () => { CF.c = null; renderDishes(); });
  $("#cfSearch").addEventListener("input", e => { CF.q = e.target.value; renderCatFill(); });
  renderCatFill();
}
function renderCatFill() {
  const el = $("#cfList"); if (!el || !CF.c) return;
  const q = norm(CF.q.trim()), list = Object.entries(S.foods).filter(([, f]) => !q || norm(f.name).includes(q)).sort((a, b) => a[1].name.localeCompare(b[1].name));
  el.innerHTML = list.length ? list.map(([id, f]) => `<label class="cf-o"><input type="checkbox" data-cf="${esc(id)}" ${typesOf(f).includes(CF.c) ? "checked" : ""}>${ph(f.photo) ? `<img class="dthumb" src="${esc(ph(f.photo))}" alt="">` : `<span class="dthumb" aria-hidden="true">${esc(dishType(typesOf(f)[0])?.[2] || (f.ean ? "🏷️" : "🍽️"))}</span>`}<span>${esc(f.name)}</span></label>`).join("")
    : `<p class="muted small">${Object.keys(S.foods).length ? "Aucun plat ne correspond." : "Pas encore de plat enregistré."}</p>`;
  $$("#cfList [data-cf]").forEach(cb => cb.onchange = () => {
    const f = S.foods[cb.dataset.cf]; if (!f) return;
    const cur = typesOf(f); f.types = cb.checked ? [...new Set([...cur, CF.c])] : cur.filter(t => t !== CF.c); delete f.type; save();
  });
}
// tick the foods of a category
const FF = { c: null, q: "" };
function openFCatFill(c) {
  const ci = fcatInfo(c); if (!ci) return; FF.c = c; FF.q = "";
  openModal(sheet(`Ranger dans ${ci[2]} ${ci[1]}`, `<div id="ffList" class="cflist"></div>`,
    `<label class="asearch">${SVG(MODE_SVG("search"))}<input type="search" id="ffSearch" placeholder="Chercher un aliment…" autocomplete="off" aria-label="Chercher un aliment"></label>`,
    `<button class="btn primary big" data-act="close">OK</button>`), () => { FF.c = null; renderBase(); });
  $("#ffSearch").addEventListener("input", e => { FF.q = e.target.value; renderFCatFill(); });
  renderFCatFill();
}
function renderFCatFill() {
  const el = $("#ffList"); if (!el || !FF.c) return;
  const q = norm(FF.q.trim()), all = baseFoods(), list = all.filter(f => !q || norm(f.name + " " + (f.kw || "")).includes(q)).sort((a, b) => (inFCat(b, FF.c) - inFCat(a, FF.c)) || a.name.localeCompare(b.name)).slice(0, 150);
  el.innerHTML = list.length ? list.map(f => `<label class="cf-o"><input type="checkbox" data-ff="${esc(f.id)}" ${inFCat(f, FF.c) ? "checked" : ""}>${foodAva({ cat: f.cat, name: f.name })}<span>${esc(f.name)}</span></label>`).join("") : `<p class="muted small">Aucun aliment ne correspond.</p>`;
  $$("#ffList [data-ff]").forEach(cb => cb.onchange = () => {
    const f = all.find(x => x.id === cb.dataset.ff); if (!f) return;
    const t = (S.settings.ftags ||= {}), extra = (t[f.id] || []).filter(c => c !== f.cat);
    if (cb.checked) t[f.id] = [...new Set([...extra, FF.c])];
    else if (FF.c !== f.cat) t[f.id] = extra.filter(c => c !== FF.c);
    else {
      // its own category: it moves to one of its other categories, it can't be left with none
      const next = extra.find(c => BASE_CATS.some(([b]) => b === c)) || extra[0];
      if (!next) { cb.checked = true; return toast("Un aliment garde au moins une catégorie"); }
      S.base[f.id] = { ...(S.base[f.id] || {}), cat: next }; t[f.id] = extra.filter(c => c !== next); f.cat = next;
    }
    save();
  });
}
let DM = null;
const MEAL_SHORT = { pdj: "Petit-déj", dej: "Déjeuner", gouter: "Goûter", diner: "Dîner" };
// a dish of "Mes plats", or a base food (Plats → Aliments): pick the meal and the amount, add
function openDishToMeal(id, base) {
  const f = base ? baseFoods(true).find(x => x.id === id) : S.foods[id]; if (!f) return;
  const tm = base ? [] : typesOf(f).map(t => dishType(t)[3]).filter(Boolean), dm = tm.includes(defaultMeal()) ? defaultMeal() : tm[0] || defaultMeal();
  DM = { id, f, base, meal: dm, Q: pickState(base ? f : { ...f, id: "mes:" + id }) };
  openModal(sheet(f.name, `<div id="dmBody" class="iq"></div>`), () => { DM = null; });
  renderDishToMeal();
}
function renderDishToMeal() {
  const el = $("#dmBody"), f = DM?.f; if (!el || !f) return;
  DM.Q.render = renderDishToMeal;
  el.innerHTML = `${ph(f.photo) ? `<img class="dbanner" src="${esc(ph(f.photo))}" alt="">` : ""}
    ${DM.base ? `<span class="iq-h">${foodAva({ cat: f.cat, name: f.name })}<span class="iq-t"><b class="iq-n">${esc(f.portion)}</b><span class="muted small">${r0(f.kcal)} kcal · ${fr(r1(f.p))} g de protéines</span></span>${foodStar(f.name)}</span>` : ""}
    <div class="mealseg" role="group" aria-label="Repas">${MEALS.map(([m]) => `<button data-act="dm-meal" data-meal="${m}" aria-pressed="${m === DM.meal}"><span aria-hidden="true">${MEAL_ICON[m]}</span>${MEAL_SHORT[m]}</button>`).join("")}</div>
    ${qtyHtml("dm", DM.Q)}
    <button class="btn primary big" data-act="dm-add">Ajouter au ${esc(mealLabel(DM.meal).toLowerCase())}${esc(dayOf(S.date))} · <span class="num" id="dmK"></span> kcal</button>
    ${DM.base ? `<button class="linkbtn" data-act="base-open-edit" data-id="${esc(DM.id)}">Modifier cet aliment</button>` : ""}`;
  qtyWire("dm", () => { $("#dmK").textContent = r0(qVals(DM.Q).kcal); });
}
/* ---------- recipes (Plats tab, third view): browse sites in the browser, share or paste a link, Claude reads it ---------- */
const RECIPE_SITES = [
  ["Free The Pickle", "https://freethepickle.fr/", "Recettes végétariennes gourmandes et faciles"],
  ["Jow", "https://jow.fr/", "Recettes simples et rapides, avec filtre végétarien"],
  ["Marmiton", "https://www.marmiton.org/recettes/recherche.aspx?aqt=v%C3%A9g%C3%A9tarien", "Le plus grand site français, recherche « végétarien »"],
  ["Clea Cuisine", "https://www.cleacuisine.fr/", "Cuisine végétarienne et saine"],
  ["750g", "https://www.750g.com/cuisine/vege/vegetarienne/", "Rubrique végétarienne d'un grand site"],
  ["Cuisine Addict", "https://cuisine-addict.com/cuisine/regime-alimentaire/vegetarien/", "Recettes faciles et colorées, rubrique végétarienne"],
  ["Vegan Pratique", "https://vegan-pratique.fr/recettes/", "Des centaines de recettes 100 % végétales"],
  ["La petite Okara", "https://lapetiteokara.fr/category/recettes/", "Blog végane populaire, beaucoup de tofu"],
  ["Love and Lemons", "https://www.loveandlemons.com/vegetarian-recipes/", "En anglais, Claude traduit à l'import"],
  ["Minimalist Baker", "https://minimalistbaker.com/recipe-index/", "En anglais, recettes en 10 ingrédients max"],
  ["Rainbow Plant Life", "https://rainbowplantlife.com/", "En anglais, végane et riche en protéines"],
];
const REC = { url: "", addOpen: false };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const okUrl = u => /^https:\/\/[^\s]+\.[^\s]+/.test(u);
function renderRecipes() {
  const mine = S.settings.recSites || [];
  const site = (n, u, d, i) => `<div class="rsite"><a href="${esc(u)}" target="_blank" rel="noopener"><b>${esc(n)}</b><span class="muted small">${esc(d || hostOf(u))}</span></a>${i != null ? `<button class="ing-x" data-act="rec-site-del" data-i="${i}" aria-label="Retirer ${esc(n)}">✕</button>` : `<span class="chev" aria-hidden="true">↗</span>`}</div>`;
  const el = $("#recBody"); if (!el) return;
  el.innerHTML = `${S.settings.apiKey ? "" : `<button class="pastille" data-act="goto-profil-key">🔑 Ajoute ta clé Claude dans Profil <span aria-hidden="true">›</span></button>`}
    <div class="row"><input type="text" id="recUrl" placeholder="Coller le lien d'une recette" value="${esc(REC.url)}" autocomplete="off" inputmode="url" style="flex:1 1 180px" ${S.settings.apiKey ? "" : "disabled"}><button class="btn primary" data-act="rec-import" ${S.settings.apiKey ? "" : "disabled"}>Importer</button>${helpQ("rec")}</div>
    <span class="label">Trouver une recette</span>
    <div class="rsites">${RECIPE_SITES.map(([n, u, d]) => site(n, u, d)).join("")}${mine.map((x, i) => site(x.n, x.u, "", i)).join("")}</div>
    ${REC.addOpen ? `<div class="unit-new"><input type="text" id="rsN" placeholder="Nom du site" aria-label="Nom du site"><input type="text" id="rsU" placeholder="https://…" aria-label="Adresse du site" inputmode="url">
      <button class="btn primary sm" data-act="rec-site-ok">OK</button><button class="btn ghost sm" data-act="rec-site-add">Annuler</button></div>`
      : `<button class="linkbtn" data-act="rec-site-add">＋ Ajouter un site</button>`}`;
  $("#recUrl").oninput = e => { REC.url = e.target.value.trim(); };
  $("#recUrl").onkeydown = e => { if (e.key === "Enter") importRecipe(REC.url); };
}
// best effort: many recipe sites let images be read cross-origin, otherwise the dish simply has no photo
async function photoFromUrl(u) {
  if (!okUrl(u)) return "";
  try { const r = await fetch(u, { mode: "cors" }); if (!r.ok) return ""; return await dishThumb(await r.blob()); } catch { return ""; }
}
// Page text through a reader service that allows browser requests (r.jina.ai). Only the public recipe link is sent.
async function readPage(url) {
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
    const r = await fetch("https://r.jina.ai/" + url, { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length < 300) return null;
    const img = text.match(/!\[[^\]]*\]\((https:\/\/[^)\s]+\.(?:jpe?g|png|webp)[^)\s]*)\)/i)?.[1] || "";
    // keep the recipe card: the end of long pages matters more than the blog intro
    return { text: text.length > 40000 ? text.slice(0, 8000) + "\n[…]\n" + text.slice(-32000) : text, img };
  } catch { return null; }
}
async function importRecipe(url) {
  url = String(url || "").trim();
  if (!okUrl(url)) { toast("Colle le lien complet de la recette (https://…)."); return $("#recUrl")?.focus(); }
  if (!S.settings.apiKey) return toast("Ajoute ta clé API OpenRouter dans Profil pour importer des recettes.");
  openDish(null);
  const d = DD; d.url = url; d.aiOpen = false; d.top = true; d.busy = true; d.msg = `📖 Lecture de la recette sur ${hostOf(url)}…`; renderDishEd();
  try {
    const pg = await readPage(url);
    if (DD !== d) return;
    d.msg = `✨ Claude prépare la liste d'ingrédients… (10 à 30 secondes)`; renderDishEd();
    const r = await (await AI()).importRecipe(S.settings.apiKey, { url, page: pg?.text, types: BASE_TYPES.map(t => t[0]), prefs: S.settings.prefs });
    const photo = await photoFromUrl(r.image || pg?.img);
    if (DD !== d) return; // editor closed meanwhile
    d.name = r.name; d.serv = Math.max(1, r0(r.servings)) || 1; d.portion = r.portion; d.ings = r.ingredients.map(ingFromClaude);
    d.types = (r.types || []).filter(dishType); if (photo) d.photo = photo;
    d.note = String(r.comment || "").trim(); d.msg = "Vérifie les quantités puis enregistre.";
    REC.url = "";
  } catch (e) { if (DD !== d) return; d.msg = "⚠️ " + await aiMessage(e); }
  d.busy = false; renderDishEd();
}
// opened from Android "Partager → Nabooru": ?url=… or a link inside ?text=…
function sharedRecipe() {
  const sp = new URLSearchParams(location.search);
  if (!sp.has("url") && !sp.has("text")) return;
  const found = [sp.get("url"), sp.get("text"), sp.get("title")].map(x => String(x || "").match(/https:\/\/[^\s]+/)?.[0]).find(Boolean);
  history.replaceState(null, "", location.pathname);
  if (!found) return;
  S.tab = "plats"; BS.view = "mine"; REC.url = found; renderAll();
  importRecipe(found);
}

/* ---------- one dish shared as a link: …/#plat=<compressed JSON>. The hash never reaches the server. ---------- */
const b64u = bytes => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const pipeBytes = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const sig = x => typeof x === "number" ? +x.toPrecision(5) : x;
async function dishLink(src) {
  const r = dishRecord(src);
  return packLink("plat", { n: r.name, po: r.portion, s: r.serv, t: r.types, no: r.note, u: r.url, ti: r.tips, ph: /^https:/.test(r.photo || "") ? r.photo : undefined, i: packIngs(r.ings) });
}
const packIngs = ings => ings.map(({ src: _s, ...it }) => ({ ...it, amount: sig(it.amount), dens: sig(it.dens), b: Object.fromEntries(Object.entries(it.b).map(([k, v]) => [k, sig(v)])) }));
async function packLink(kind, o) {
  const raw = new TextEncoder().encode(JSON.stringify(o));
  const code = typeof CompressionStream === "function" ? "z" + b64u(await pipeBytes(raw, new CompressionStream("deflate-raw"))) : "j" + b64u(raw);
  return `${location.origin}${location.pathname}#${kind}=${code}`;
}
// the dish as plain text (readable anywhere), the Nabooru link at the end only when the message stays under
// Discord's 2,000 characters (a longer message is refused there)
const SHARE_MAX = 1950;
async function shareDish() {
  if (!DD?.ings.length) return;
  const name = DD.name.trim() || S.foods[DD.id]?.name || "Plat", link = await dishLink({ ...DD, name }), v = per(ingTotal(DD.ings), Math.max(1, num(DD.serv, 1)));
  const text = [`🍽️ ${name}${DD.serv > 1 ? ` (${DD.serv} parts)` : ""}`, `Par part : ${r0(v.kcal)} kcal · ${fr(r1(v.p))} g de protéines`, "",
    "Ingrédients :", ...DD.ings.map(it => `• ${it.name} : ${ingLabel(it)}`),
    ...(DD.url ? ["", `Recette d'origine : ${DD.url}`] : [])].join("\n");
  const withLink = `${text}\n\nOuvrir dans Nabooru : ${link}`, msg = withLink.length <= SHARE_MAX ? withLink : text;
  if (navigator.share) return navigator.share({ title: name, text: msg }).catch(() => {});
  try { await navigator.clipboard.writeText(msg); toast(msg === text ? "Recette copiée (sans le lien Nabooru, trop long)" : "Recette copiée"); } catch { toast("Impossible de copier la recette."); }
}
/* ---------- a whole meal shared the same way: …/#repas=<compressed JSON>. Opened in Nabooru, it is ready to paste. ---------- */
async function shareMeal(m) {
  const es = day().entries.filter(e => e.meal === m); if (!es.length) return closeModal();
  const sub = mealSub(day(), m), label = mealLabel(m);
  const text = [`${MEAL_ICON[m]} ${label}`, `${nf(sub.k)} kcal · ${fr(sub.p)} g de protéines`, "", ...es.map(e => `• ${e.name} (${entryAmt(e)})`)].join("\n");
  const pack = withIngs => packLink("repas", { m, e: es.map(e => { const f = withIngs && dishOfEntry(e); return {
    n: e.name, po: e.portion, q: sig(num(e.qty, 1)), v: ["kcal", "p", "g", "l", "fv"].map(k => sig(num(e[k]))), g0: e.g0 ? sig(e.g0) : undefined, ml: e.ml ? 1 : undefined, us: e.unitSet ? 1 : undefined, pk: e.pack, mi: e.mi,
    ...(f ? { s: f.serv || 1, i: packIngs(f.ings) } : {}) }; }) });
  // too long for one message: the link first loses the ingredients of the dishes (their values stay), then goes away
  let msg = text;
  for (const full of [true, false]) { const x = `${text}\n\nOuvrir dans Nabooru : ${await pack(full)}`; if (x.length <= SHARE_MAX) { msg = x; break; } }
  if (navigator.share) { await navigator.share({ title: label, text: msg }).catch(() => {}); return closeModal(); }
  closeModal();
  try { await navigator.clipboard.writeText(msg); toast(msg === text ? "Repas copié en texte (sans le lien Nabooru, trop long)" : "Repas copié en texte"); } catch { toast("Impossible de copier le repas."); }
}
async function sharedMeal() {
  const o = await openLink("repas"); if (o === undefined) return;
  const m = MEALS.some(([k]) => k === o?.m) ? o.m : "dej";
  const es = (Array.isArray(o?.e) ? o.e : []).filter(e => e && typeof e.n === "string" && e.n.trim() && Array.isArray(e.v)).slice(0, 60).map(e => {
    const [kcal, p, g, l, fv] = [0, 1, 2, 3, 4].map(i => lnkNum(e.v[i])), ings = lnkIngs(e.i);
    const mi = e.mi && typeof e.mi === "object" ? Object.fromEntries(Object.entries(e.mi).filter(([, v]) => typeof v === "number" && isFinite(v)).slice(0, 60)) : null;
    return { name: lnkStr(e.n, 120), portion: lnkStr(e.po, 120), qty: lnkNum(e.q) || 1, kcal, p, g, l, fv, ...(lnkNum(e.g0) ? { g0: lnkNum(e.g0), ml: !!e.ml } : {}), ...(e.us ? { ml: !!e.ml, unitSet: true } : {}),
      ...(lnkNum(e.pk) ? { pack: lnkNum(e.pk) } : {}), ...(mi && Object.keys(mi).length ? { mi } : {}), ...(ings.length ? { dish: { ings, serv: Math.max(1, Math.round(lnkNum(e.s))) } } : {}) };
  });
  if (!es.length) return toast("Ce lien de repas est abîmé ou incomplet.");
  CLIP = { meal: m, k: null, es };
  closeModal(); S.tab = "jour"; renderAll();
  toast(`${mealLabel(m)} reçu. Appui long sur un repas pour coller.`, null, 6000);
}
// what a Nabooru link holds: undefined when the page wasn't opened by one, null when it is damaged
async function openLink(kind) {
  const m = location.hash.match(new RegExp(`^#${kind}=([jz])([A-Za-z0-9_-]+)$`)); if (!m) return undefined;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    let bytes = unb64u(m[2]);
    if (m[1] === "z") bytes = await pipeBytes(bytes, new DecompressionStream("deflate-raw"));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { return null; }
}
const lnkNum = x => { const v = Number(x); return isFinite(v) && v > 0 ? v : 0; }, lnkStr = (x, k) => typeof x === "string" ? x.slice(0, k) : "";
const lnkIngs = list => { const n = lnkNum, str = lnkStr; return (Array.isArray(list) ? list : []).filter(it => it && it.name && it.b && typeof it.b === "object").slice(0, 80).map(it => ({
    name: str(it.name, 80), unit: it.unit === "x" ? "x" : "g", amount: n(it.amount), ...(it.portion ? { portion: str(it.portion, 80) } : {}),
    ...(Array.isArray(it.units) ? { units: it.units.filter(u => u && typeof u === "object").slice(0, 10) } : {}), ...(it.u && typeof it.u === "object" ? { u: it.u } : {}),
    ...(it.ml ? { ml: true, dens: n(it.dens) || 1 } : {}), b: { kcal: n(it.b.kcal), p: n(it.b.p), g: n(it.b.g), l: n(it.b.l), fv: n(it.b.fv) } })); };
async function sharedDish() {
  const o = await openLink("plat"); if (o === undefined) return;
  const n = lnkNum, str = lnkStr, ings = lnkIngs(o?.i);
  if (!o?.n || !ings.length) return toast("Ce lien de plat est abîmé ou incomplet.");
  S.tab = "plats"; BS.view = "mine"; renderAll();
  const name = str(o.n, 120), twin = dishByName(name);
  DD = { ...dishState(null), name, portion: str(o.po, 80), serv: Math.max(1, Math.round(n(o.s))) || 1, ings, note: str(o.no, 2000), url: safeLink(o.u) || "",
    types: (Array.isArray(o.t) ? o.t : []).filter(t => typeof t === "string" && dishType(t)), tips: (Array.isArray(o.ti) ? o.ti : []).filter(t => t && typeof t === "object" && t.apres).slice(0, 10).map(t => ({ type: ["ajout", "marque"].includes(t.type) ? t.type : "remplacement", avant: str(t.avant, 120), apres: str(t.apres, 120), gainP: n(t.gainP), pourquoi: str(t.pourquoi, 400) })),
    aiOpen: false, top: true, msg: twin ? "Plat reçu. Tu en as déjà un du même nom : renomme celui-ci avant d'enregistrer." : "Plat reçu : vérifie, puis enregistre-le dans tes plats." };
  const d = DD; showDish();
  if (o.ph) { const p = await photoFromUrl(safeLink(o.ph)); if (p && DD === d) { d.photo = p; renderDishEd(); } }
}


/* ---------- weekly menu & shopping list (Plats → Menu) ----------
   A list of dishes per week (Monday to Sunday), with no day or meal:
   S.settings.wplan = { "<monday YYYY-MM-DD>": [{ id, q, eaten }] } — id is a dish of "Mes plats", q = portions planned, eaten = portions already noted. */
const MENU = { off: 0, q: 1, s: "", cat: "all" };
const weekOf = k => weekKeys(k)[0];
const menuWeek = () => weekOf(addDays(TODAY(), MENU.off * 7));
const planLeft = x => Math.max(0, num(x.q, 1) - num(x.eaten, 0));
// the old plan by day and meal becomes the list of its week
function migratePlan() {
  const p = S.settings.plan; if (!p) return;
  const w0 = weekOf(TODAY()), wp = (S.settings.wplan ||= {});
  for (const [k, d] of Object.entries(p)) if (weekOf(k) >= w0) for (const l of Object.values(d)) for (const x of l) if (!x.done && S.foods[x.id]) {
    const L = (wp[weekOf(k)] ||= []), same = L.find(y => y.id === x.id); if (same) same.q = num(same.q, 1) + num(x.q, 1); else L.push({ id: x.id, q: num(x.q, 1) });
  }
  delete S.settings.plan; save();
}
const weekList = w => { migratePlan(); return (S.settings.wplan || {})[w] || []; };
function weekSet(w, items) {
  const wp = { ...(S.settings.wplan || {}) };
  if (items.length) wp[w] = items; else delete wp[w];
  const old = weekOf(addDays(TODAY(), -14)); for (const x of Object.keys(wp)) if (x < old) delete wp[x];
  S.settings.wplan = wp; save();
}
function planAdd(w, id, q) {
  const items = weekList(w).map(x => ({ ...x })), same = items.find(x => x.id === id && planLeft(x) > 0);
  if (same) same.q = num(same.q, 1) + q; else items.push({ id, q });
  weekSet(w, items);
}
// dishes of the week still to eat, shown on the Assiette at the meals they suit
const suitsMeal = (f, m) => typesOf(f).length ? fitsMeal(f, m) : m === "dej" || m === "diner";
const planFor = (k, m) => { const w = weekOf(k); return weekList(w).map((x, i) => ({ x, i, w })).filter(({ x }) => planLeft(x) > 0 && S.foods[x.id] && suitsMeal(S.foods[x.id], m)).slice(0, 3); };
function renderMenu() {
  const el = $("#menuCard"); if (!el) return;
  const w = menuWeek(), days = weekKeys(w), items = weekList(w), n = items.filter(x => planLeft(x) > 0).length;
  const wLab = MENU.off === 0 ? "Cette semaine" : MENU.off === 1 ? "Semaine prochaine" : `Semaine du ${dateOf(days[0]).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
  const row = (x, i) => { const f = S.foods[x.id], left = planLeft(x), done = left <= 0;
    return `<div class="wrow${done ? " done" : ""}">${f ? foodAva({ dish: f }) : `<span class="fava" aria-hidden="true">🍽️</span>`}
      <span class="wrow-t"><b>${done ? "✓ " : ""}${esc(f ? f.name : "Plat supprimé")}</b><span class="muted small num">${num(x.eaten) ? `${fr(r1(num(x.eaten)))} part${num(x.eaten) > 1 ? "s" : ""} mangée${num(x.eaten) > 1 ? "s" : ""} sur ${fr(num(x.q, 1))}` : `${fr(num(x.q, 1))} part${num(x.q, 1) > 1 ? "s" : ""}`}</span></span>
      <span class="wq"><button class="icobtn" data-act="plan-q" data-d="-1" data-i="${i}" aria-label="Une part de moins">−</button><button class="icobtn" data-act="plan-q" data-d="1" data-i="${i}" aria-label="Une part de plus">＋</button></span>
      <button class="ing-x" data-act="plan-del" data-i="${i}" aria-label="Retirer ${esc(f ? f.name : "ce plat")}">✕</button></div>`; };
  el.innerHTML = `<div class="card-h"><h2>${ic("cal")}Menu${helpQ("menu")}</h2></div>
    <div class="hnav"><button data-act="menu-prev" aria-label="Semaine précédente" ${MENU.off <= 0 ? "disabled" : ""}>‹</button><b style="text-transform:none">${esc(wLab)}</b><button data-act="menu-next" aria-label="Semaine suivante" ${MENU.off >= 3 ? "disabled" : ""}>›</button></div>
    <div class="pl-act"><button class="btn primary pl-main" data-act="plan-pick">＋ Ajouter des plats</button><button class="btn pl-side" data-act="shop-open">🛒 Courses${n + lowN() ? ` <span class="cnt num">${n + lowN()}</span>` : ""}</button></div>
    <div class="wlist">${items.length ? items.map(row).join("") : `<p class="muted small">Aucun plat prévu pour cette semaine.</p>`}</div>
    <button class="linkbtn" data-act="cook-open">🍳 Que cuisiner ?</button>`;
}
function openPlanPick() {
  MENU.q = 1; MENU.s = ""; MENU.cat = "all";
  openModal(sheet("Ajouter au menu", `<div id="planList" class="est"></div>`, `<label class="asearch">${SVG(MODE_SVG("search"))}<input type="search" id="planSearch" placeholder="Chercher un plat…" autocomplete="off" aria-label="Chercher un plat"></label>
    <div class="cats" id="planCat" role="group" aria-label="Catégorie"></div>
    <div class="chips" id="planQ" role="group" aria-label="Portions">${[1, 2, 3, 4, 6].map(q => `<button class="chip sm num" data-q="${q}" aria-pressed="${q === 1}">${fr(q)} part${q > 1 ? "s" : ""}</button>`).join("")}</div>`,
    `<button class="btn primary big" data-act="close">OK</button>`).replace('class="sheet"', 'class="sheet tall"'), () => renderMenu());
  $("#planSearch").oninput = e => { MENU.s = e.target.value; renderPlanList(); };
  $("#planQ").onclick = e => { const c = e.target.closest("[data-q]"); if (!c) return; MENU.q = num(c.dataset.q); $$("#planQ .chip").forEach(x => x.setAttribute("aria-pressed", String(x === c))); };
  $("#planCat").onclick = e => { const c = e.target.closest("[data-pc]"); if (!c) return; MENU.cat = c.dataset.pc; renderPlanList(); };
  renderPlanList();
}
function renderPlanList() {
  const q = norm(MENU.s.trim()), all = Object.entries(S.foods);
  const cats = [catInfo("all"), ...(all.some(([, f]) => isFavF(f.name)) ? [catInfo("fav")] : []), ...catTiles()].filter(c => c[0] === "all" || all.some(([, f]) => inCat(f, c[0])));
  if (!cats.some(c => c[0] === MENU.cat)) MENU.cat = "all";
  $("#planCat").innerHTML = cats.map(c => `<button class="chip" data-pc="${esc(c[0])}" aria-pressed="${MENU.cat === c[0]}">${c[0] === "all" ? "Tous" : `${esc(c[2])} ${esc(c[1])}`}</button>`).join("");
  const inWeek = new Map(weekList(menuWeek()).filter(x => planLeft(x) > 0).map(x => [x.id, planLeft(x)]));
  const list = sortDishesFor(all.filter(([, f]) => inCat(f, MENU.cat) && (!q || norm(f.name).includes(q))));
  $("#planList").innerHTML = list.length ? list.slice(0, 80).map(([id, f]) => `<div class="frow is-dish"><button class="frow-m" data-act="plan-add" data-id="${esc(id)}">${foodAva({ dish: f })}
      <span class="frow-t"><span class="nm">${esc(f.name)}${PLAT_TAG}</span><span class="mac">${inWeek.has(id) ? `✓ ${fr(inWeek.get(id))} part${inWeek.get(id) > 1 ? "s" : ""} prévue${inWeek.get(id) > 1 ? "s" : ""}` : `${f.ings?.length ? `${f.ings.length} ingrédients · ` : ""}${esc(f.portion || "1 part")}`}</span></span><span class="k num">${r0(f.kcal)}<small> kcal</small></span></button>
      <button class="frow-add" data-act="plan-add" data-id="${esc(id)}" aria-label="Prévoir ${esc(f.name)}">${PLUS_SVG}</button></div>`).join("")
    : `<p class="muted small">${all.length ? "Aucun plat ne correspond." : "Aucun plat. Crée ou importe tes plats dans « Mes plats »."}</p>`;
}
// shopping list: ingredients of the planned dishes not eaten yet, scaled to the portions, summed by name
function shopList() {
  const items = new Map(), noIngs = [];
  const catOf = it => { const f = it.src ? baseFoods(true).find(x => x.id === it.src) : findBaseFood(it.name); return f?.cat || "autre"; };
  for (const x0 of weekList(menuWeek())) {
    const left = planLeft(x0); if (left <= 0) continue;
    const x = { ...x0, q: left }, f = S.foods[x.id]; if (!f) continue;
    if (!f.ings?.length) { noIngs.push(`${f.name}${x.q !== 1 ? " ×" + fr(x.q) : ""}`); continue; }
    const k2 = x.q / Math.max(1, num(f.serv, 1));
    for (const it of f.ings) {
      const kind = it.unit !== "g" ? "x" : it.ml ? "ml" : "g", key = norm(it.name) + "|" + kind;
      const cur = items.get(key) || { name: it.name, kind, amt: 0, u: it.u, portion: it.portion, cat: catOf(it) };
      cur.amt += kind === "ml" ? it.amount / (it.dens || 1) * k2 : it.amount * k2;
      items.set(key, cur);
    }
  }
  return { list: [...items.entries()].map(([key, v]) => ({ key, ...v })), noIngs };
}
// what to buy, said the way you'd buy it: pieces rounded up, weights rounded; a pinch or a spoonful shows no amount at all
const SPOON = /^(c\.|cuill|pinc|filet|trait|zeste|gousse)/i;
const qtyTxt = v => {
  if (v.kind === "x") { const t = xTxt(v.amt, { portion: v.portion, name: v.name }); return /c\. à|cuill|pinc/i.test(t) ? "" : t; }
  if (v.kind === "ml") return v.amt < 30 ? "" : v.amt >= 1000 ? `${fr(r1(v.amt / 1000))} l` : `${Math.ceil(v.amt / 10) * 10} ml`;
  if (v.u && !SPOON.test(v.u.n)) { const n = Math.max(1, Math.ceil(v.amt / v.u.g - 0.05)); return `${n} ${esc(n > 1 ? plural1(v.u.n) : v.u.n)}`; }
  return v.amt < 30 ? "" : v.amt >= 1000 ? `${fr(r1(v.amt / 1000))} kg` : `${Math.ceil(v.amt / 10) * 10} g`;
};
// shop aisles, from where the product is kept at home and its food group
const RAYONS = [["fl", "🥦 Fruits et légumes"], ["frais", "🧀 Frais"], ["poisson", "🐟 Poisson"], ["epicerie", "🥫 Épicerie"], ["sucre", "🍯 Petit-déj et sucré"], ["epices", "🧂 Épices et condiments"], ["surgel", "❄️ Surgelés"], ["boisson", "🥤 Boissons"], ["autre", "📦 Autres"]];
function rayonOf(name, cat) {
  const n = low(name), t = pnGuess(name);
  if (/\b(saumon|cabillaud|truite|colin|merlu|crevettes?|poissons?)\b/.test(n) && t !== "conserve" && t !== "congel") return "poisson";
  if (cat === "boisson" || /\b(jus|soda|eau gazeuse|eau minerale)\b/.test(n)) return "boisson";
  return { fl: "fl", frigo: "frais", congel: "surgel", placard: "epicerie", conserve: "epicerie", epices: "epices", sucre: "sucre" }[t]
    || { veg: "fl", fruit: "fl", lait: "frais", prot: "frais", leg: "epicerie", fec: "epicerie", gras: "epicerie", graine: "epicerie", epi: "epicerie", pdj: "sucre", snack: "sucre" }[cat] || "autre";
}
function openShop() {
  openModal(sheet("Liste de courses", `<div id="shopBody"></div>`).replace('class="sheet"', 'class="sheet tall"'));
  renderShop();
}
function renderShop() {
  const el = $("#shopBody"); if (!el) return;
  const { list, noIngs } = shopList(), done = S.settings.shopDone || {}, RL = Object.fromEntries(RAYONS);
  const groups = {}; for (const v of list) (groups[rayonOf(v.name, v.cat)] ||= []).push(v);
  const order = RAYONS.map(r => r[0]);
  const lows = pantry().filter(x => x.low), have = list.filter(v => pantryHas(v.name)).length;
  const xs = shopExtra(), left = list.filter(v => !done[v.key]).length + lows.length + xs.filter(x => !x.done).length;
  const addRow = `<div class="row shop-add"><input type="text" id="shopNew" placeholder="Ajouter : lessive, 6 œufs, citrons…" autocomplete="off" enterkeyhint="done" style="flex:3 1 180px"><button class="btn primary sm" data-act="shop-x-add" style="flex:0 0 auto">Ajouter</button></div>`;
  const mine = xs.length ? `<h3 class="shop-h">✏️ Ajoutés par toi</h3><div class="shop">${xs.map(x => `<label class="shop-i ${x.done ? "done" : ""}"><input type="checkbox" data-sx="${esc(x.id)}" ${x.done ? "checked" : ""}><span>${esc(x.n)}</span><button class="shop-del" data-act="shop-x-del" data-id="${esc(x.id)}" aria-label="Retirer ${esc(x.n)}">✕</button></label>`).join("")}</div>` : "";
  const anyDone = Object.keys(done).some(k => done[k] && list.some(v => v.key === k));
  el.innerHTML = `<div class="row shop-top"><span class="muted small num" style="flex:1 1 auto">${left} article${left > 1 ? "s" : ""}${helpQ("shop")}</span><button class="btn sm" data-act="shop-copy">📋 Copier</button>${navigator.share ? `<button class="btn sm" data-act="shop-share">📤 Partager</button>` : ""}${anyDone ? `<button class="btn ghost sm" data-act="shop-reset">Tout décocher</button>` : ""}</div>
    ${addRow}${mine}
    ${lows.length ? `<h3 class="shop-h">🔸 À racheter (garde-manger)</h3><div class="shop">${lows.map(x => `<label class="shop-i"><input type="checkbox" data-pn="${esc(x.id)}"><span>${esc(x.n)}</span><b class="num"></b></label>`).join("")}</div>` : ""}
    ${Object.keys(groups).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(c => `<h3 class="shop-h">${esc(RL[c] || c)}</h3>
      <div class="shop">${groups[c].sort((a, b) => a.name.localeCompare(b.name)).map(v => `<label class="shop-i ${done[v.key] ? "done" : ""} ${pantryHas(v.name) ? "have" : ""}"><input type="checkbox" data-shop="${esc(v.key)}" ${done[v.key] ? "checked" : ""}><span>${esc(v.name)}${pantryHas(v.name) ? ` <em class="have-t">🏠 ${norm(pantryHas(v.name).n) === norm(v.name) ? "déjà chez toi" : "chez toi : " + esc(pantryHas(v.name).n)}</em>` : ""}</span><b class="num">${qtyTxt(v)}</b></label>`).join("")}</div>`).join("")}
    ${noIngs.length ? `<p class="note">Sans liste d'ingrédients (à prévoir à part) : ${noIngs.map(esc).join(", ")}.</p>` : ""}
    ${list.length || lows.length || xs.length ? "" : `<p class="muted small">Rien à acheter pour l'instant.</p>`}`;
  const inp = $("#shopNew"); inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); shopAddExtra(); } };
  el.onchange = e => {
    const sx = e.target.closest("[data-sx]");
    if (sx) { const x = shopExtra().find(y => y.id === sx.dataset.sx); if (x) { x.done = sx.checked; if (x.done && pnGuess(x.n) !== "autre" && !pantryHas(x.n) && pnPut([x.n], "auto")) toast(`${x.n} : ajouté à ton garde-manger`); } save(); renderShop(); renderPantry(); return; }
    const p = e.target.closest("[data-pn]");
    if (p) { const x = pantry().find(y => y.id === p.dataset.pn); if (x) { delete x.low; save(); toast(`${x.n} : rangé dans ton garde-manger`); } renderPantry(); return renderShop(); }
    const c = e.target.closest("[data-shop]"); if (!c) return;
    S.settings.shopDone = { ...(S.settings.shopDone || {}), [c.dataset.shop]: c.checked }; if (!c.checked) delete S.settings.shopDone[c.dataset.shop];
    const v = list.find(y => y.key === c.dataset.shop);
    if (c.checked && v && !pantryHas(v.name) && pnPut([v.name], "auto")) toast(`${v.name} : ajouté à ton garde-manger`);
    save(); renderShop(); renderPantry();
  };
}
// items typed by hand in the shopping list (saved with the settings)
const shopExtra = () => (S.settings.shopExtra ||= []);
function shopAddExtra() {
  const inp = $("#shopNew"), n = inp?.value.trim().slice(0, 80); if (!n) return;
  if (!shopExtra().some(x => !x.done && norm(x.n) === norm(n))) shopExtra().push({ id: "x" + uid(), n });
  save(); renderShop(); $("#shopNew")?.focus();
}
const shopText = () => { const { list } = shopList(), done = S.settings.shopDone || {};
  return "🛒 Courses\n" + shopExtra().filter(x => !x.done).map(x => `- ${x.n}\n`).join("") + pantry().filter(x => x.low).map(x => `- ${x.n} (à racheter)\n`).join("") + list.filter(v => !done[v.key]).sort((a, b) => a.cat.localeCompare(b.cat) || a.name.localeCompare(b.name)).map(v => `- ${v.name}${qtyTxt(v) ? " : " + qtyTxt(v).replace(/&amp;/g, "&") : ""}${pantryHas(v.name) ? " (déjà au garde-manger ?)" : ""}`).join("\n"); };
/* ---------- pantry (Plats → Aliments): what is already at home, by place ---------- */
const PN_TAGS = [["frigo", "🧊", "Frigo"], ["congel", "❄️", "Congélateur"], ["fl", "🧺", "Fruits et légumes"], ["placard", "🌾", "Placard"], ["conserve", "🥫", "Conserves et bocaux"], ["epices", "🧂", "Épices et condiments"], ["sucre", "🍯", "Petit-déj et sucré"], ["autre", "📦", "Autre"]];
const PN = { q: "" };
const pantry = () => S.settings.pantry || [];
const low = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe");
const PN_GUESS = [
  ["congel", /surgel|congel|\bglaces?\b/],
  ["conserve", /conserve|bocal|boite|\b(pois chiches|haricots (rouges|blancs)|flageolets|thon|maquereaux?|sardines?|tomates? (concassees?|pelees?)|coulis|mais doux|lentilles cuites)\b/],
  ["sucre", /\b(sucre|miel|confiture|chocolat|cacao|cereales|biscuits?|cafe|the|tisane|sirop|muesli|granola|beurre de cacahuete|puree d'amande)\b/],
  ["epices", /\b(sel|poivre|epices?|curry|cumin|paprika|curcuma|herbes|origan|thym|romarin|cannelle|moutarde|sauce|vinaigre|huile|bouillon|levure|piment|muscade|tahini?|ketchup|mayonnaise|pesto|ras el hanout|garam masala|zaatar|gomasio)\b/],
  ["frigo", /\b(oeufs?|lait|yaourts?|skyr|fromages?|beurre|creme|tofu|tempeh|saumon|houmous|compote|feta|mozzarella|ricotta|cottage|kefir|parmesan|emmental|comte|chevre|faisselle|petits?.suisses?|seitan|fromage blanc|graines germees|germ.?line|alfalfa|luzerne)\b/],
  ["placard", /\b(pates|riz|quinoa|semoule|boulgour|flocons|avoine|farine|lentilles|pois casses|haricots secs|pain|couscous|polenta|sarrasin|nouilles|pst|proteines de soja|graines|noix|amandes?|noisettes|cajou|chia|lin|sesame|tournesol)\b/],
];
const CAT2PN = { veg: "fl", fruit: "fl", lait: "frigo", prot: "frigo", leg: "placard", fec: "placard", epi: "epices", gras: "placard", graine: "placard", pdj: "sucre", snack: "sucre", boisson: "autre", plat: "frigo" };
function pnGuess(name) {
  const n = low(name);
  for (const [t, re] of PN_GUESS) if (re.test(n)) return t;
  if (SEASON.some(x => n.includes(low(x.n).replace(/s$/, "")))) return "fl";
  const f = findBaseFood(name); return (f && CAT2PN[f.cat]) || "autre";
}
// loose match between a shopping item and a pantry item: every word of the shorter name is in the longer one
const PN_STOP = new Set(["de", "du", "des", "la", "le", "les", "en", "au", "aux", "et", "frai", "fraiche", "bio", "conserve", "boite", "bocal", "cuit", "cuite", "sec", "seche", "surgele", "surgelee", "nature", "entier", "entiere", "demi", "ecreme", "pot"]);
const pnWords = s => norm(s).replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).map(w => w.replace(/[sx]$/, "")).filter(w => w.length > 2 && !PN_STOP.has(w));
function pantryHas(name) {
  const A = pnWords(name); if (!A.length) return null;
  return pantry().find(x => { const B = pnWords(x.n); if (!B.length) return false; const [s1, s2] = A.length <= B.length ? [A, B] : [B, A]; return s1.every(w => s2.includes(w)); }) || null;
}
const lowN = () => pantry().filter(x => x.low).length;
const pnQ = x => Math.max(1, num(x.q, 1));
function pnPut(names, tag, q = 1) {
  const list = [...pantry()], have = new Set(list.map(x => norm(x.n))); let n = 0;
  for (const raw of names) {
    const nm = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 60); if (!nm || have.has(norm(nm))) continue;
    have.add(norm(nm)); list.push({ id: uid(), n: nm[0].toUpperCase() + nm.slice(1), t: PN_TAGS.some(t => t[0] === tag) ? tag : pnGuess(nm), ...(q > 1 ? { q: r0(q) } : {}) }); n++;
  }
  S.settings.pantry = list; save(); return n;
}
function renderPantry() {
  const el = $("#pantryCard"); if (!el) return;
  el.hidden = BS.view !== "pantry"; if (el.hidden) return;
  const list = pantry(), lows = list.filter(x => x.low).length;
  el.innerHTML = `<div class="card-h"><h2>${ic("fridge")}Mon garde-manger${helpQ("pantry")}</h2>${list.length ? `<span class="muted small num">${list.length} produit${list.length > 1 ? "s" : ""}</span>` : ""}</div>
    <div class="pl-act"><button class="btn primary pl-main" data-act="pn-pick"><span aria-hidden="true">＋</span> Ajouter</button><button class="btn pl-side" data-act="cook-open">🍳 Que cuisiner ?</button></div>
    ${lows ? `<button class="pn-buy" data-act="shop-open">🛒 ${lows} produit${lows > 1 ? "s" : ""} à racheter : voir la liste de courses</button>` : ""}
    ${list.length > 6 ? `<input type="search" id="pnSearch" placeholder="Chercher dans mon garde-manger…" autocomplete="off" value="${esc(PN.q || "")}">` : ""}
    <div id="pnItems"></div>`;
  const s = $("#pnSearch"); if (s) s.oninput = e => { PN.q = e.target.value; renderPantryItems(); };
  renderPantryItems();
}
function renderPantryItems() {
  const el = $("#pnItems"); if (!el) return;
  const q = norm((PN.q || "").trim()), list = pantry().filter(x => !q || norm(x.n).includes(q)), groups = {};
  for (const x of list) (groups[x.t] ||= []).push(x);
  el.innerHTML = list.length ? PN_TAGS.filter(([t]) => groups[t]).map(([t, i, l]) => `<h3 class="pn-h">${i} ${esc(l)} <span class="muted num">${groups[t].length}</span></h3>
    <div class="pn-rows">${groups[t].sort((a, b) => a.n.localeCompare(b.n)).map(x => { const d = expDays(x); return `<div class="pn-r ${x.low ? "low" : ""}" data-act="pn-edit" data-id="${esc(x.id)}" role="button" tabindex="0">
      <span class="pn-rn">${pnQ(x) > 1 ? `<span class="pn-q num">×${pnQ(x)}</span>` : ""}${esc(x.n)}</span>
      <span class="pn-rb">${x.low ? `<span class="pn-tag low">🔸 bientôt fini</span>` : ""}${d !== null && d <= 7 ? `<span class="pn-tag ${d <= 2 ? "soon" : ""}">⏳ ${esc(expTxt(d))}</span>` : ""}</span>
      <button class="pn-x" data-act="pn-del" data-id="${esc(x.id)}" aria-label="Retirer ${esc(x.n)}">✕</button></div>`; }).join("")}</div>`).join("")
    : pantry().length ? `<p class="muted small">Rien ne correspond à « ${esc(PN.q)} ».</p>`
    : `<p class="muted small">Note ce que tu as déjà chez toi, comme les ingrédients d'un plat. Il est rangé par endroit (frigo, placard, épices…). Dans la liste de courses du Menu, ces produits sont surlignés en vert, et « Que cuisiner ? » te dit quels plats tu peux faire.</p>`;
}
// add to the pantry the same way as an ingredient to a dish: search the foods, tap to add
function pnIngNames() {
  const seen = new Set(), out = [];
  for (const f of Object.values(S.foods)) for (const it of f.ings || []) { const k = norm(it.name); if (!seen.has(k)) { seen.add(k); out.push({ id: "ing:" + it.name, name: it.name, cat: "mine" }); } }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
const pnIn = n => pantry().find(x => norm(x.n) === norm(n));
function pnRow(f, K) {
  const has = pnIn(f.name), t = PN_TAGS.find(x => x[0] === pnGuess(f.name));
  const c = K.cat.get(lc(f.name)) || (CAT_ICON[f.cat] ? f.cat : "");
  return `<div class="frow${has ? " pn-has" : ""}"><button class="frow-m" data-act="pnp-add" data-n="${esc(f.name)}">${c || nameIcon(f.name) ? foodAva({ cat: c, name: f.name }) : `<span class="fava" aria-hidden="true">${f.cat === "off" ? "🏷️" : t[1]}</span>`}
    <span class="frow-t"><span class="nm">${esc(f.name)}</span><span class="mac">${has ? `✓ ×${pnQ(has)} dans ton garde-manger` : `${t[1]} ${esc(t[2])}`}</span></span><span></span></button>
    <button class="frow-add${has ? " done" : ""}" data-act="pnp-add" data-n="${esc(f.name)}" aria-label="Ajouter ${esc(f.name)}">${has ? `<b class="num">×${pnQ(has) + 1}</b>` : PLUS_SVG}</button></div>`;
}
function pnAddOne(n, q = 1) {
  const ex = pnIn(n);
  if (ex) { ex.q = pnQ(ex) + q; delete ex.low; save(); toast(`${ex.n} : ×${ex.q} dans ton garde-manger`); }
  else if (pnPut([n], "auto", q)) toast(`${n} : ajouté au garde-manger`);
  renderPantry(); bumpAdd();
}
function openPnItem(id) {
  const x = pantry().find(y => y.id === id); if (!x) return;
  openModal(sheet("Mon garde-manger", `<button class="pn-low ${x.low ? "on" : ""}" data-act="pn-low" data-id="${esc(id)}" aria-pressed="${!!x.low}">🔸 ${x.low ? "Bientôt fini : dans la liste de courses" : "Bientôt fini ? L'ajouter à la liste de courses"}</button>
    <div class="form-grid"><div class="field"><label for="pnEdit">Nom</label><input type="text" id="pnEdit" value="${esc(x.n)}"></div>
    <div class="field"><label for="pnQty">Quantité</label><span class="stepper"><button type="button" data-step="pnQty" data-d="-1" aria-label="Un de moins">−</button><input type="number" id="pnQty" min="1" max="99" step="1" inputmode="numeric" value="${pnQ(x)}"><button type="button" data-step="pnQty" data-d="1" aria-label="Un de plus">+</button></span></div>
    <div class="field"><label for="pnExp">À consommer avant (facultatif)</label><input type="date" id="pnExp" value="${esc(x.exp || "")}"></div></div>
    <span class="label">Rangement</span><div class="chips" id="pnTags">${PN_TAGS.map(([t, i, l]) => `<button class="chip" data-t="${t}" aria-pressed="${x.t === t}">${i} ${esc(l)}</button>`).join("")}</div>
    <div class="actions"><button class="btn primary" data-act="pn-save" data-id="${esc(id)}">Enregistrer</button><button class="btn ghost danger" data-act="pn-del" data-id="${esc(id)}">Retirer du garde-manger</button></div>`));
  $("#pnTags").onclick = e => { const c = e.target.closest("[data-t]"); if (c) $$("#pnTags .chip").forEach(y => y.setAttribute("aria-pressed", String(y === c))); };
}
// "Que cuisiner ?": my dishes ranked by what is already at home; small amounts (spices, oil) don't count as missing
const COOK = { ideas: null, busy: false, msg: "" };
function cookList() {
  return Object.entries(S.foods).filter(([, f]) => f.ings?.length).map(([id, f]) => {
    const main = f.ings.filter(it => !(it.unit === "g" && num(it.amount) > 0 && num(it.amount) < 8));
    const miss = main.filter(it => !pantryHas(it.name)).map(it => it.name);
    return { id, f, n: main.length, miss };
  }).sort((a, b) => a.miss.length - b.miss.length || b.f.p - a.f.p);
}
function openCook() {
  COOK.msg = "";
  openModal(sheet("Que cuisiner ?", `<div id="cookBody"></div>`).replace('class="sheet"', 'class="sheet tall"'));
  renderCook();
}
function renderCook() {
  const el = $("#cookBody"); if (!el) return;
  const list = cookList(), ok = list.filter(x => x.miss.length <= 3 && x.n > x.miss.length);
  el.innerHTML = `<div class="ai-box"><b>✨ Idées de Claude avec tes produits</b>
      <span class="small">3 repas protéinés à faire avec ce que tu as (au plus 1 ou 2 choses à acheter).</span>
      <div><button class="btn primary sm" data-act="cook-ai" ${COOK.busy ? "disabled" : ""}>${COOK.busy ? `<span class="spin" aria-hidden="true"></span> Claude cherche…` : COOK.ideas ? "🔄 3 autres idées" : "Me proposer 3 idées"}</button></div>
      ${COOK.msg ? `<p class="note" role="status">${esc(COOK.msg)}</p>` : ""}
      ${COOK.ideas ? COOK.ideas.map(x => `<div class="cook-i"><b>${esc(x.titre)}</b><span class="small">${esc(x.description)}</span><span class="small num"><b>${r0(x.kcal)} kcal</b> · <span style="color:var(--prot);font-weight:700">${r0(x.p)} g protéines</span></span></div>`).join("") : ""}</div>
    <h3 class="shop-h">Mes plats, du plus faisable au moins faisable</h3>
    ${ok.length ? `<div class="cook-l">${ok.map(x => `<div class="cook-r"><span class="dtx"><b>${esc(x.f.name)}</b>
        <span class="small ${x.miss.length ? "" : "cook-ok"}">${x.miss.length ? `Il manque : ${x.miss.slice(0, 3).map(esc).join(", ")}` : "✓ Tu as tout"}</span>
        <span class="small num muted">${r0(x.f.kcal)} kcal · ${fr(r1(x.f.p))} g protéines par part</span></span>
      <button class="btn sm" data-act="cook-plan" data-id="${esc(x.id)}">📅 Prévoir</button></div>`).join("")}</div>`
      : `<p class="muted small">${list.length ? "Aucun de tes plats ne se fait avec ton garde-manger actuel (il manque plus de 3 ingrédients). Ajoute des produits, ou demande des idées à Claude." : "Tes plats avec une liste d'ingrédients apparaîtront ici. Crée ou importe des plats dans « Mes plats »."}</p>`}`;
}
async function cookAi() {
  if (COOK.busy) return;
  if (!pantry().length) { COOK.msg = "Ajoute d'abord des produits dans ton garde-manger."; return renderCook(); }
  COOK.busy = true; COOK.msg = ""; renderCook();
  try {
    const d = day(), gap = r0(targets(d).p - totals(d).p);
    COOK.ideas = await (await AI()).cookFromPantry(S.settings.apiKey, { items: pantry().map(x => x.n).join(", "), prefs: S.settings.prefs, protLeft: gap });
  } catch (e) { COOK.msg = (await aiMessage(e)) || ""; }
  COOK.busy = false; renderCook();
}
function cookPlan(id) {
  planAdd(weekOf(TODAY()), id, 1);
  closeModal(); renderAll();
  toast("Ajouté au menu de la semaine : un toucher sur l'Assiette pour le noter");
}
// use-by dates
const expDays = x => x.exp ? Math.round((dateOf(x.exp) - dateOf(TODAY())) / 864e5) : null;
const expTxt = d => d < 0 ? "date passée" : d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `dans ${d} j`;
function renderPnAlert() {
  const el = $("#pnAlert"); if (!el) return;
  const soon = pantry().filter(x => { const d = expDays(x); return d !== null && d <= 2; }).sort((a, b) => a.exp.localeCompare(b.exp));
  el.hidden = !soon.length || S.date !== TODAY(); if (el.hidden) return;
  el.innerHTML = `<div class="card-h"><h2>⏳ À manger vite</h2><button class="linkbtn" data-act="pn-goto">Mon garde-manger</button></div>
    <div class="pn-list">${soon.map(x => `<button class="pn-soon ${expDays(x) < 0 ? "late" : ""}" data-act="pn-edit" data-id="${esc(x.id)}">${esc(x.n)} <span class="small">· ${expTxt(expDays(x))}</span></button>`).join("")}</div>
    <span class="muted small">Pense à les utiliser dans ton prochain repas. Touche un produit pour changer sa date ou le retirer.</span>`;
}
// seasonal fruits and vegetables for this month: a daily pick, half fruits half vegetables
function seasonNow() {
  const m = dateOf(S.date).getMonth() + 1, rnd = seeded("saison|" + S.date), mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const now = SEASON.filter(x => x.m.includes(m));
  return [...mix(now.filter(x => x.t === "f")).slice(0, 4), ...mix(now.filter(x => x.t === "l")).slice(0, 5)];
}
function openSeasonAll() {
  const m = dateOf(S.date).getMonth() + 1, now = SEASON.filter(x => x.m.includes(m)), month = dateOf(S.date).toLocaleDateString("fr-FR", { month: "long" });
  const grp = (t, title) => { const l = now.filter(x => x.t === t).sort((a, b) => a.n.localeCompare(b.n));
    return `<h3 class="shop-h">${title} <span class="num">· ${l.length}</span></h3><div class="chips sea-all">${l.map(x => `<button class="chip" data-act="season" data-n="${esc(x.n)}">${x.i} ${esc(x.n)}</button>`).join("")}</div>`; };
  openModal(sheet(`De saison en ${month}`, `<p class="muted small">Fruits et légumes de saison en France ce mois-ci. Touche-en un pour l'ajouter à un repas.</p>
    ${grp("f", "🍎 Fruits")}${grp("l", "🥕 Légumes")}`));
}
function seasonPick(name) {
  const meal = S.date === TODAY() ? defaultMeal() : "dej", key = norm(name);
  const f = baseFoods().find(x => norm(x.name).replace(/\(.*?\)/g, "").trim() === key);
  openAdd(meal);
  if (f) { addState.sel = pickState(f); renderPickQty(); }
  else { $("#foodSearch").value = name; addState.q = name; renderFoodList(); }
}
/* ---------- base foods (Plats tab, second view) ---------- */
const BS = { view: "mine", q: "", cat: null, showHidden: false };
const BASE_CATS = CATS.filter(([c]) => c !== "recent" && c !== "mes");
/* categories of foods, like the dishes': the base ones (name and emoji can be changed), then yours. A food can be in several. */
function foodCats() {
  const e = S.settings.fcatEdit || {};
  // "Plats" (ready-made dishes) has no shipped food any more: shown only if you put one of yours in it
  const plat = Object.values(S.base).some(f => f.custom && f.cat === "plat") || Object.values(S.settings.ftags || {}).some(t => t.includes("plat"));
  return [...BASE_CATS.filter(([c]) => c !== "plat" || plat).map(([c, l]) => [c, e[c]?.name || l, e[c]?.emoji || CAT_ICON[c] || "🍽️"]), ...(S.settings.fcats || []).map(c => [c.id, c.name, c.emoji])];
}
const isMyFCat = c => (S.settings.fcats || []).some(x => x.id === c);
// a food's own category (f.cat, chosen when it is created or edited) plus the extra ones it was ticked into (S.settings.ftags)
const fcatsOf = f => [f.cat, ...(S.settings.ftags?.[f.id] || []).filter(c => c !== f.cat)];
const inFCat = (f, c) => c === "all" ? true : c === "fav" ? isFavF(f.name) : fcatsOf(f).includes(c);
const fcatInfo = c => c === "all" ? ["all", "Tous les aliments", "🗂️"] : c === "fav" ? ["fav", "Favoris", "⭐"] : foodCats().find(x => x[0] === c);
const fcatName = c => fcatInfo(c)?.[1] || "";
function renderBase() {
  $$(".pv-row [data-pv]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pv === BS.view)));
  $("#baseCard").hidden = BS.view !== "base"; $("#mineCard").hidden = BS.view !== "mine"; $("#menuCard").hidden = BS.view !== "menu";
  if (BS.view === "menu") renderMenu();
  renderPantry();
  const q = norm(BS.q.trim()), all = baseFoods(true);
  if (BS.cat && !fcatInfo(BS.cat)) BS.cat = null;
  if (!BS.cat && !q) {
    const shown = all.filter(f => !f.hidden), cnt = c => shown.filter(f => inFCat(f, c)).length;
    $("#baseCat").innerHTML = "";
    $("#baseList").innerHTML = `<div class="ctiles">${[...(shown.some(f => isFavF(f.name)) ? [fcatInfo("fav")] : []), ...foodCats(), fcatInfo("all")].map(c => ctile(c, cnt(c[0]), "fcat-open", "aliment")).join("")}
      <button class="ctile new" data-act="fcat-new"><span class="ce" aria-hidden="true">＋</span><span class="cn">Nouvelle catégorie</span></button></div>`;
    return;
  }
  const real = BS.cat && BS.cat !== "all" && BS.cat !== "fav";
  $("#baseCat").innerHTML = BS.cat ? catHead(BS.cat, "fcat-back", real ? `<button class="icobtn" data-act="fcat-fill" data-c="${esc(BS.cat)}" aria-label="Ranger des aliments ici" title="Ranger des aliments ici">${PLUS_SVG}</button><button class="icobtn" data-act="fcat-edit" data-c="${esc(BS.cat)}" aria-label="Modifier la catégorie" title="Modifier la catégorie">${GEAR_SVG}</button>` : "", fcatInfo) : "";
  let list = all.filter(f => !f.hidden && (!BS.cat || inFCat(f, BS.cat)) && (!q || norm(f.name + " " + (f.kw || "")).includes(q)));
  list.sort((a, b) => a.name.localeCompare(b.name));
  const hidden = all.filter(f => f.hidden);
  const row = f => `<div class="drow brow" data-act="base-edit" data-id="${esc(f.id)}" role="button" tabindex="0">${foodAva({ cat: f.cat, name: f.name })}
      <span class="dtx"><b>${esc(f.name)}${f.custom ? ` <span class="tag">ajouté</span>` : f.edited ? ` <span class="tag">modifié</span>` : ""}</b><span class="muted small">${esc(f.portion)} · ${esc(fcatsOf(f).map(fcatName).filter(Boolean).join(", "))}</span>
        <span class="small num"><b>${r0(f.kcal)} kcal</b> · <span style="color:var(--prot);font-weight:700">${r1(f.p)} g protéines</span></span></span>
      ${foodStar(f.name)}</div>`;
  $("#baseList").innerHTML = (list.length ? list.map(row).join("") : `<p class="muted small">Aucun aliment ne correspond.</p>`)
    + (hidden.length ? `<button class="linkbtn" data-act="base-show-hidden" style="margin-top:10px">${BS.showHidden ? "Cacher" : "Voir"} les ${hidden.length} aliment${hidden.length > 1 ? "s" : ""} masqué${hidden.length > 1 ? "s" : ""}</button>` + (BS.showHidden ? hidden.map(f => `<div class="drow muted-row"><span class="dtx"><b>${esc(f.name)}</b><span class="muted small">${esc(f.portion)}</span></span><button class="btn soft sm" data-act="base-unhide" data-id="${esc(f.id)}">Réafficher</button></div>`).join("") : "") : "");
}
function openBase(id, pre) {
  const all = baseFoods(true), f0 = id ? all.find(x => x.id === id) : null, f = f0 || pre || null, orig = id ? FOODS.find(x => x.id === id) : null;
  openModal(sheet(f0 ? "Modifier l'aliment" : "Nouvel aliment de base", `
    <div class="ai-box">
      <b>Remplir avec Claude${helpQ("baseai")}</b>
      <div class="row"><input type="text" id="bAiText" placeholder="Ex. 1 yaourt grec 0 % (150 g)" style="flex:3 1 180px"><button class="btn primary sm" id="bAi" style="flex:0 0 auto">Remplir</button></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="bName">Nom</label><input type="text" id="bName" value="${esc(f?.name || "")}"></div>
      <div class="field"><label for="bPortion">Portion</label><input type="text" id="bPortion" value="${esc(f?.portion || "100 g")}"></div>
      <div class="field"><label for="bGr">Poids de la portion (g)</label><input type="number" id="bGr" inputmode="numeric" min="0" placeholder="facultatif" value="${f0 ? f0.grams || "" : f?.grams || 100}"></div>
      <div class="field"><label for="bPack">Paquet entier (g ou ml)</label><input type="number" id="bPack" inputmode="numeric" min="0" placeholder="facultatif" value="${f?.pack || ""}"></div>
      <div class="field"><label for="bCat">Catégorie</label><select id="bCat">${BASE_CATS.map(([c, l]) => `<option value="${c}" ${(f?.cat || "prot") === c ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field"><label for="bK">kcal / portion</label><input type="number" id="bK" inputmode="numeric" value="${f?.kcal != null ? r0(f.kcal) : ""}"></div>
      <div class="field"><label for="bP">Protéines (g)</label><input type="number" id="bP" step="0.1" inputmode="decimal" value="${f?.p != null ? r1(f.p) : ""}"></div>
      <div class="field"><label for="bG">Glucides (g)</label><input type="number" id="bG" step="0.1" inputmode="decimal" value="${f?.g != null ? r1(f.g) : ""}"></div>
      <div class="field"><label for="bL">Lipides (g)</label><input type="number" id="bL" step="0.1" inputmode="decimal" value="${f?.l != null ? r1(f.l) : ""}"></div>
      <div class="field"><label for="bFv">Fruits et légumes (portions)</label><input type="number" id="bFv" step="0.5" min="0" inputmode="decimal" value="${r1(f?.fv || 0)}"></div>
    </div>
    <div class="note" id="bMsg">${orig && f.edited ? `Valeurs d'origine : ${esc(orig.portion)}, ${orig.kcal} kcal, P ${orig.p} · G ${orig.g} · L ${orig.l} g.` : ""}</div>
    <div class="actions"><button class="btn primary" id="bSave">Enregistrer</button>
      ${orig && f.edited ? `<button class="btn" data-act="base-reset" data-id="${esc(id)}">Rétablir l'original</button>` : ""}
      ${orig ? `<button class="btn ghost danger" data-act="base-hide" data-id="${esc(id)}">Masquer</button>` : f0 ? `<button class="btn ghost danger" data-act="base-del" data-id="${esc(id)}">Supprimer</button>` : ""}</div>`));
  $("#bAi").onclick = async () => {
    const text = $("#bAiText").value.trim(); if (!text) { $("#bAiText").focus(); return; }
    const btn = $("#bAi"); btn.disabled = true; $("#bMsg").textContent = "Claude cherche les valeurs…";
    try {
      const r = await (await AI()).estimateFood(S.settings.apiKey, { text, cats: BASE_CATS });
      $("#bName").value = r.name; $("#bPortion").value = r.portion; $("#bCat").value = r.cat; $("#bK").value = r0(r.kcal); $("#bP").value = r1(r.p); $("#bG").value = r1(r.g); $("#bL").value = r1(r.l); $("#bFv").value = r1(r.fv);
      $("#bMsg").textContent = "Vérifie puis enregistre.";
    } catch (e) { $("#bMsg").textContent = await aiMessage(e); }
    btn.disabled = false;
  };
  $("#bSave").onclick = () => {
    const name = $("#bName").value.trim(); if (!name) { $("#bName").focus(); return; }
    const rec = { name: name.slice(0, 120), portion: $("#bPortion").value.trim().slice(0, 80) || "1 portion", cat: $("#bCat").value, kcal: r0($("#bK").value), p: r1($("#bP").value), g: r1($("#bG").value), l: r1($("#bL").value), fv: Math.max(0, r1($("#bFv").value)) };
    const gr = r0(num($("#bGr").value)); rec.grams = gr > 0 ? gr : 0;
    const pk = r0(num($("#bPack").value)); if (pk > 0) rec.pack = pk;
    if (S.base[id]?.units) rec.units = S.base[id].units;
    if (orig) S.base[id] = rec; else S.base[id || "b" + uid()] = { ...rec, custom: true, ...(S.base[id]?.ean ? { ean: S.base[id].ean } : {}) };
    save(); closeModal(); renderAll(); toast("Aliment enregistré");
  };
}
function renderAll() { applyDefaults(); renderPnAlert(); renderPnUse(); renderMealNudge(); renderHeader(); renderDishes(); renderBase(); renderBanner(); renderRecap(); renderSum(); renderIdeas(); renderMeals(); renderMealSheet(); renderMove(); renderWeek(); renderProfile(); }

/* ---------- modal plumbing ---------- */
let onClose = null;
function openModal(html, closeHook) {
  const wasOpen = !!$("#modalRoot").innerHTML;
  if (wasOpen && onClose) onClose(); // swap sheets without touching history
  $("#modalRoot").innerHTML = `<div class="overlay" data-act="overlay">${html}</div>`;
  document.body.style.overflow = "hidden"; onClose = closeHook || null;
  if (!wasOpen) history.pushState({ modal: true }, "");
}
function closeModal(fromPop) {
  if (!$("#modalRoot").innerHTML) return;
  const hook = onClose; onClose = null; if (hook) hook();
  $("#modalRoot").innerHTML = ""; document.body.style.overflow = "";
  if (!fromPop && history.state?.modal) history.back();
}
window.addEventListener("popstate", () => closeModal(true)); // Android back button closes sheets
let toastT;
let toastFn = null, toastNext = "";
// act = [label, fn]: a button in the toast (e.g. Annuler), kept on screen a bit longer
function toast(msg, act, ms) {
  const r = $("#toastRoot"); toastFn = act ? act[1] : null;
  r.innerHTML = `<div class="toast${act ? " has-act" : ""}" role="status">${esc(msg)}${act ? `<button class="toast-act" data-act="toast-act">${esc(act[0])}</button>` : ""}</div>`;
  clearTimeout(toastT); toastT = setTimeout(() => {
    r.innerHTML = ""; toastFn = null;
    if (toastNext) { const m = toastNext; toastNext = ""; confetti(); toast(m); }
  }, ms || (act ? 6000 : 2400));
}
const sheet = (title, body, extraHead = "", foot = "") => `<div class="sheet${foot ? " has-f" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-h"><div class="x"><h2>${esc(title)}</h2><button class="close" data-act="close" aria-label="Fermer">✕</button></div>${extraHead}</div><div class="sheet-b">${body}</div>${foot ? `<div class="sheet-f">${foot}</div>` : ""}</div>`;

/* ---------- food icons: a dish (several foods together) looks different from a single food ---------- */
const CAT_ICON = { prot: "💪", lait: "🥛", leg: "🫘", fec: "🍞", veg: "🥦", fruit: "🍎", graine: "🥜", plat: "🥘", pdj: "🥣", snack: "🍪", gras: "🫒", epi: "🛒", boisson: "🥤" };
// lookups by name, built once per list
function kindMaps() {
  const dish = new Map(), cat = new Map();
  for (const f of Object.values(S.foods)) if (!(f.ean && !f.ings?.length)) dish.set(lc(f.name), f);
  for (const f of baseFoods(true)) cat.set(lc(f.name), f.cat);
  return { dish, cat };
}
function kindOf(f, K = kindMaps()) {
  const id = String(f.id || "");
  if (id.startsWith("off:")) return { off: true, name: f.name };
  const d = id.startsWith("mes:") ? S.foods[id.slice(4)] : K.dish.get(lc(f.name));
  if (d && !(d.ean && !d.ings?.length)) return { dish: d };
  return { cat: K.cat.get(lc(f.name)) || (CAT_ICON[f.cat] ? f.cat : ""), name: f.name };
}
// an emoji from the food's name (saumon 🐟, œuf 🥚, ananas 🍍…), before falling back on its category
const NAME_ICON = [
  [/\b(whey|proteine en poudre|isolat)\b/, "💪"], [/\b(saumon|thon|maquereaux?|sardines?|poissons?|cabillaud|truite|colin|merlu)\b/, "🐟"], [/\b(crevettes?|gambas)\b/, "🦐"],
  [/\b(oeufs?|omelette)\b/, "🥚"], [/\b(tofu|tempeh|seitan|soja)\b/, "🫛"], [/\b(poulet|dinde|jambon|boeuf|steak|viande|porc|saucisses?|knacki|lardons?)\b/, "🍗"],
  [/\b(fromages?|emmental|comte|feta|mozzarella|parmesan|chevre|ricotta|cheddar|camembert|raclette)\b/, "🧀"], [/\b(yaourts?|skyr|fromage blanc|faisselle|petits?.suisses?|cottage|kefir)\b/, "🥛"], [/\b(lait|creme)\b/, "🥛"], [/\b(beurre de cacahuetes?|puree d'amandes?)\b/, "🥜"], [/\bbeurre\b/, "🧈"],
  [/\b(lentilles?|pois chiches?|haricots?|flageolets?|feves?|houmous|pois casses)\b/, "🫘"], [/\b(riz|risotto)\b/, "🍚"], [/\b(pates?|spaghetti|tagliatelles?|penne|fusilli|nouilles?|lasagnes?|ravioli)\b/, "🍝"],
  [/\b(croissant|viennoiseries?|pain au chocolat)\b/, "🥐"], [/\b(pain|baguette|tartines?|brioche|biscottes?|wrap|tortilla)\b/, "🍞"], [/\b(flocons|avoine|muesli|granola|cereales|porridge)\b/, "🥣"], [/\b(pizza)\b/, "🍕"],
  [/\b(patates? douces?)\b/, "🍠"], [/\b(pommes? de terre|patates?|frites|puree)\b/, "🥔"], [/\b(quinoa|boulgour|semoule|couscous|sarrasin|polenta)\b/, "🌾"],
  [/\bananas\b/, "🍍"], [/\bbananes?\b/, "🍌"], [/\b(pommes?|compote)\b/, "🍎"], [/\bpoires?\b/, "🍐"], [/\b(oranges?|clementines?|mandarines?|agrumes?)\b/, "🍊"], [/\bcitrons?\b/, "🍋"],
  [/\b(fraises?|framboises?|myrtilles?|fruits rouges|cerises?)\b/, "🍓"], [/\b(raisins?)\b/, "🍇"], [/\b(kiwis?)\b/, "🥝"], [/\b(mangues?)\b/, "🥭"], [/\b(peches?|abricots?|nectarines?|prunes?|dattes?|figues?|pruneaux?)\b/, "🍑"],
  [/\b(avocats?)\b/, "🥑"], [/\b(tomates?)\b/, "🍅"], [/\b(carottes?)\b/, "🥕"], [/\b(brocolis?|chou|choux|epinards?|haricots verts|courgettes?|poireaux?|salade|laitue|roquette|concombres?|legumes?|ratatouille|soupe|veloute)\b/, "🥦"],
  [/\b(champignons?)\b/, "🍄"], [/\b(poivrons?)\b/, "🫑"], [/\b(aubergines?)\b/, "🍆"], [/\b(mais)\b/, "🌽"], [/\b(oignons?|ail|echalotes?)\b/, "🧅"],
  [/\b(amandes?|noix|noisettes?|cajou|cacahuetes?|pistaches?|graines?|beurre de cacahuete|puree d'amande)\b/, "🥜"], [/\b(huile|olives?)\b/, "🫒"],
  [/\b(chocolat|cacao|nutella|pate a tartiner)\b/, "🍫"], [/\b(biscuits?|cookies?|gateaux?|madeleines?|barres?)\b/, "🍪"], [/\b(miel|confiture|sirop|sucre)\b/, "🍯"], [/\b(glaces?)\b/, "🍨"],
  [/\b(cafe|expresso|cappuccino)\b/, "☕"], [/\b(the|tisane|infusion)\b/, "🍵"], [/\b(jus|smoothie)\b/, "🧃"], [/\b(vin|biere|cidre)\b/, "🍷"], [/\b(eau|soda|coca|limonade)\b/, "🥤"],
  [/\b(epices?|sel|poivre|curry|cumin|paprika|curcuma|herbes|sauce|moutarde|vinaigre|ketchup|mayonnaise|pesto|bouillon)\b/, "🧂"],
];
const NICO = new Map();
function nameIcon(name) {
  const n = low(name); if (NICO.has(n)) return NICO.get(n);
  const hit = NAME_ICON.find(([re]) => re.test(n.replace(/[’']/g, "'")))?.[1] || ""; NICO.set(n, hit); return hit;
}
function foodAva(k) {
  if (k.dish) { const p = ph(k.dish.photo); return `<span class="fava dish" aria-hidden="true">${p ? `<img src="${esc(p)}" alt="">` : ic("pot")}</span>`; }
  return `<span class="fava" aria-hidden="true">${(k.name && nameIcon(k.name)) || (k.off ? "🏷️" : CAT_ICON[k.cat] || "🍽️")}</span>`;
}
const PLAT_TAG = "";

/* ---------- quantity picker, the same on every "add" screen (meal, dish, ingredient, edit) ----------
   Q = { amt: grams (or ml, or portions when x), x: counted by the portion only, ml, u: chosen unit {k, n, g},
         units: [{k: "g" | "ml" | "u" | "pack", n, g: grams in one unit}], per: values per gram (or per portion), pack } */
const QX = {};
const qShown = Q => Q.amt / (Q.u?.g || 1);
const qCount = Q => Q.x || !["g", "ml"].includes(Q.u?.k);
const qVals = Q => ({ kcal: Q.per.kcal * Q.amt, p: Q.per.p * Q.amt, g: Q.per.g * Q.amt, l: Q.per.l * Q.amt, fv: (Q.per.fv || 0) * Q.amt });
const plural1 = w => { const i = w.indexOf(" "); return i < 0 ? plural(w) : plural(w.slice(0, i)) + w.slice(i); };
// a portion with no weight: "2 fruits" is counted fruit by fruit ("2 kiwis"), anything else by the portion ("× 1 bol")
function xUnit(f) {
  const p = String(f.portion || "portion").trim(), m = p.match(/^(\d+(?:[.,]\d+)?|½)\s+([^\d(]+?)\s*(\(.*\))?$/);
  const n = m ? (m[1] === "½" ? 0.5 : num(m[1].replace(",", "."))) : 0;
  if (!(n > 0)) return { k: "x", n: p.replace(/^1\s+/, ""), g: 1 };
  let w = m[2].trim(); const i = w.indexOf(" "), first = i < 0 ? w : w.slice(0, i);
  w = (n > 1 ? first.replace(/(eau)x$/, "$1").replace(/s$/, "") : first) + (i < 0 ? "" : w.slice(i));
  const nm = lc(String(f.name || "")).trim();
  if (/^(fruits?|l[ée]gumes?|pi[èe]ces?|unit[ée]s?|morceaux?)$/i.test(w) && nm && nm.split(/\s+/).length <= 2) w = nm.replace(/(eau)x$/, "$1").replace(/s(\s|$)/, "$1");
  return { k: "x", n: w, g: 1 / n, cnt: true };
}
// "0,5 × 2 fruits" said the way you'd say it: "1 kiwi"
function xTxt(qty, f) {
  const u = xUnit(f); if (!u.cnt) return `${fr(qty)} × ${f.portion}`;
  const n = r1(qty / u.g); return `${fr(n)} ${n > 1 ? plural1(u.n) : u.n}`;
}
const qWord = Q => Q.x ? (Q.u.cnt ? (qShown(Q) > 1 ? plural1(Q.u.n) : Q.u.n) : "× " + Q.u.n) : qCount(Q) ? (qShown(Q) > 1 ? plural(Q.u.n) : Q.u.n) : Q.u.k;
const qUnitLabel = (Q, u) => u.k === "g" || u.k === "ml" ? u.k : u.n === "part" && Q.dishServ > 1 ? `part (1/${Q.dishServ}) · ${fmtSize(u.g, Q.ml)}` : `${u.n} · ${fmtSize(u.g, Q.ml)}`;
function qTot(Q) {
  const v = qVals(Q), m = (l, x, c) => `<span class="qx-mm"><b class="num" style="color:var(${c})">${fr(r1(x))} g</b><small>${l}</small></span>`;
  return `<span class="qx-k"><b class="num">${r0(v.kcal)}</b><small>kcal</small></span>${m("Protéines", v.p, "--prot")}${m("Glucides", v.g, "--carb")}${m("Lipides", v.l, "--fat")}`;
}
function qtyHtml(pre, Q) {
  QX[pre] = Q;
  const cnt = qCount(Q), sh = qShown(Q), U = Q.u?.k;
  return `<div class="qx">
    <div class="qx-tot" id="${pre}Tot">${qTot(Q)}</div>
    <div class="qx-in"><button class="qx-pm" data-act="qx-step" data-pre="${pre}" data-d="-1" aria-label="Moins">−</button>
      <label class="qx-f"><input type="number" id="${pre}Q" class="num" value="${cnt ? r1(sh) : r0(sh)}" min="0" step="${cnt ? 0.5 : 5}" inputmode="decimal" aria-label="Quantité"><span class="qx-w" id="${pre}W">${esc(qWord(Q))}</span></label>
      <button class="qx-pm" data-act="qx-step" data-pre="${pre}" data-d="1" aria-label="Plus">+</button></div>
    ${Q.x ? "" : `<div class="qx-units" role="group" aria-label="Unité">${Q.units.map((u, i) => `<button class="chip" data-act="qx-unit" data-pre="${pre}" data-i="${i}" aria-pressed="${u === Q.u}">${esc(qUnitLabel(Q, u))}</button>`).join("")}${Q.noPack || Q.pack ? "" : `<button class="chip qx-pk" data-act="qx-pack" data-pre="${pre}" aria-expanded="${!!Q.packEdit}">＋ ${Q.ml ? "bouteille" : "paquet"}</button>`}</div>`}
    ${Q.packEdit ? `<div class="pk-own"><span class="muted small">${Q.ml ? "Bouteille entière" : "Paquet entier"}</span><input type="number" id="${pre}Pk" class="num" min="0" inputmode="numeric" placeholder="${Q.ml ? "750" : "500"}"><span class="muted small">${Q.ml ? "ml" : "g"}</span><button class="btn soft sm" data-act="qx-pack-ok" data-pre="${pre}">OK</button></div>` : ""}
    </div>`;
}
function qtyWire(pre, onInput) {
  const Q = QX[pre], inp = $("#" + pre + "Q"); if (!Q || !inp) return;
  Q.onInput = onInput; onInput?.();
  const fit = () => { inp.style.width = Math.max(1.6, String(inp.value).length * 0.62 + 0.4) + "em"; };
  fit();
  inp.oninput = () => { Q.amt = Math.max(0, num(inp.value)) * (Q.u?.g || 1); fit(); qRefresh(pre); };
  inp.onfocus = () => inp.select();
  inp.onkeydown = ev => { if (ev.key === "Enter") inp.blur(); };
  const pk = $("#" + pre + "Pk"); if (pk) { pk.focus(); pk.onkeydown = ev => { if (ev.key === "Enter") $(`[data-act=qx-pack-ok][data-pre=${pre}]`)?.click(); }; }
}
// after typing: totals, unit word and chips change, the field keeps the focus
function qRefresh(pre) {
  const Q = QX[pre]; if (!Q) return;
  const t = $("#" + pre + "Tot"); if (t) t.innerHTML = qTot(Q);
  const w = $("#" + pre + "W"); if (w) w.textContent = qWord(Q);
  const sh = qShown(Q); $$(`[data-act=qx-set][data-pre=${pre}]`).forEach(c => c.setAttribute("aria-pressed", String(Math.abs(sh - num(c.dataset.v)) < 0.01)));
  Q.onInput?.();
}
function qAct(a, b) {
  const pre = b.dataset.pre, Q = QX[pre]; if (!Q) return;
  const sh = qShown(Q), ug = () => Q.u?.g || 1;
  if (a === "qx-step") {
    const st = Q.u?.k === "pack" ? 0.25 : Q.u?.cnt ? 1 : qCount(Q) ? 0.5 : Q.u.k === "ml" ? 10 : 5;
    Q.amt = Math.max(0, num(b.dataset.d) > 0 ? Math.floor(sh / st + 1e-6) * st + st : Math.ceil(sh / st - 1e-6) * st - st) * ug();
  } else if (a === "qx-set") Q.amt = num(b.dataset.v) * ug();
  else if (a === "qx-unit") {
    const u = Q.units[num(b.dataset.i)]; if (!u) return;
    if (u.k === "g" || u.k === "ml") { if (Q.ml !== (u.k === "ml")) Q.unitSet = true; Q.ml = u.k === "ml"; }
    else { const n = Q.amt / u.g, step = u.k === "pack" ? 4 : 2; if (!(n > 0 && Math.abs(n * step - Math.round(n * step)) < 0.02)) Q.amt = u.g * (u.k === "pack" ? 0.5 : 1); }
    Q.u = u;
  } else if (a === "qx-pack") Q.packEdit = !Q.packEdit;
  else if (a === "qx-pack-ok") {
    const v = r0(num($("#" + pre + "Pk")?.value)); if (!(v > 0)) return $("#" + pre + "Pk")?.focus();
    const u = { k: "pack", n: Q.ml ? "bouteille" : "paquet", g: v };
    Q.pack = v; Q.packNew = true; Q.packEdit = false; Q.units = [...Q.units.filter(x => x.k !== "pack"), u]; Q.u = u; Q.amt = v / 2;
  }
  Q.render?.();
}

/* ---------- add food (Yazio-style: search modes on top, + adds the usual portion in one tap) ---------- */
let addState = { meal: "dej", cat: "recent", q: "", n: 0, mode: "search" };
const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").replace(/([a-z])\1+/g, "$1");
// search: every word typed must be in the name, in any order, singular or plural ("pois isolat" finds "Isolat de protéine de pois").
// 0 = no match; higher = better (name starts with it, whole words, word starts)
const sing = w => w.length > 3 ? w.replace(/[sx]$/, "") : w;
// little words are left out ("pâte à tarte" = "tarte pate"), unless only those were typed
const STOPW = new Set(["a", "au", "aux", "de", "des", "du", "d", "l", "la", "le", "les", "en", "et", "avec", "un", "une"]);
const qWords = q => { const w = norm(q).split(/[^a-z0-9]+/).filter(Boolean), k = w.filter(x => !STOPW.has(x)); return k.length ? k : w; };
// typo tolerance: 1 letter wrong from 4 letters, 2 from 8 ("sablé" ~ "sabl", "brocoli" ~ "brocolis", "pistache" ~ "pistahce")
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // two swapped letters count as one typo ("amnades")
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
      low = Math.min(low, cur[j]);
    }
    if (low > max) return max + 1; pp = prev; prev = cur;
  }
  return prev[b.length];
}
// the typed word may also be the start of a longer one, with a typo in it
function near(a, b) {
  const max = a.length >= 8 ? 2 : a.length >= 4 ? 1 : 0; if (!max) return false;
  return lev(a, b, max) <= max || (b.length > a.length && lev(a, b.slice(0, a.length), max) <= max);
}
function searchScore(name, words, q) {
  if (!words.length) return 0;
  const n = norm(name), nw = n.split(/[^a-z0-9]+/).filter(Boolean), ns = nw.map(sing);
  let sc = n.startsWith(q) ? 6 : 0;
  for (const w of words) {
    if (ns.includes(sing(w))) sc += 4; else if (nw.some(x => x.startsWith(w))) sc += 2; else if (n.includes(w)) sc += 1; else if (nw.some(x => near(w, x))) sc += 0.5; else return 0;
  }
  return sc;
}
// filter + rank a list of foods by name for the search text
function searchFoods(list, raw) {
  const q = norm(raw.trim()), words = qWords(raw), seen = new Set();
  // a match through the food's other words (kw) ranks after a match on its name
  const score = f => { const s = searchScore(f.name, words, q); if (s || !f.kw) return s; const k = searchScore(f.name + " " + f.kw, words, "\u0000"); return k ? Math.max(0.5, k - 1) : 0; };
  return list.map(f => ({ f, s: score(f) })).filter(x => { const n = norm(x.f.name); if (!x.s || seen.has(n)) return false; seen.add(n); return true; })
    .sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length).map(x => x.f);
}
const SVG = (d, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ADD_MODES = [
  ["search", "Recherche", '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>'],
  ["scan", "Code-barres", '<path d="M3.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2M17 3.5h2A1.5 1.5 0 0 1 20.5 5v2M20.5 17v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 20.5H5A1.5 1.5 0 0 1 3.5 19v-2M7.5 8v8M10.5 8v8M13 8v8M16.5 8v8"/>'],
  ["cats", "Catégories", '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>'],
  ["photo", "Photo", '<path d="M3.5 8.5A2 2 0 0 1 5.5 6.5h2l1.6-2.2h5.8L16.5 6.5h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.8" r="3.6"/>'],
  ["ai", "Décrire", '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8.5h7M8.5 11.5h4.5"/>'],
];
const MODE_SVG = k => ADD_MODES.find(x => x[0] === k)[2];
const TORCH_SVG = SVG('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>');
const BACK_SVG = SVG('<path d="M15 5.5 8.5 12l6.5 6.5"/>', "ico back");
const GEAR_SVG = SVG('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>');
const TRASH_SVG = SVG('<path d="M4.5 7h15M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5h6V7"/>');
const PLUS_SVG = SVG('<path d="M12 6v12M6 12h12"/>', "ico pl"), CHECK_SVG = SVG('<path d="m6 12.5 4 4 8-9"/>', "ico pl");
/* One add window everywhere: to a meal ("pdj"…), to the base foods ("base"), to the dish being written ("ing").
   Same tiles, same search (yours + Open Food Facts), same round + and the same quantity screen. */
function openAdd(target, keep) {
  const to = target === "base" || target === "ing" || target === "pn" ? target : "meal", meal = to === "meal" ? target : null;
  const back = keep ? addState.back : openMealId, n = keep ? addState.n || 0 : 0;
  const cat = to === "meal" ? (habitFoods(meal).length || recentFoods().length ? "pour" : allFoods().some(f => isFavF(f.name)) ? "fav" : "mes")
    : to === "pn" ? (pnIngNames().length ? "mine" : "all")
    : to === "base" && baseFoods().some(f => isFavF(f.name)) ? "fav" : "all";
  addState = { to, meal, cat, q: "", n, back, mode: "search" };
  const dayTxt = S.date === TODAY() ? "" : " · " + (S.date === addDays(TODAY(), -1) ? "hier" : S.date === addDays(TODAY(), 1) ? "demain" : dateOf(S.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }));
  const title = to === "meal" ? "Ajouter · " + mealLabel(meal) + dayTxt : to === "ing" ? "Ajouter un ingrédient" : to === "pn" ? "Ajouter au garde-manger" : "Ajouter un aliment";
  let html = sheet(title, `<div id="foodList" class="est"></div>`,
    `<div class="amodes" role="group" aria-label="Façon d'ajouter">${ADD_MODES.filter(([k]) => k !== "photo" && (k !== "cats" || to === "meal" || to === "ing")).map(([k, l, d]) => `<button class="amode" data-act="add-mode" data-m="${k}" aria-pressed="${k === "search"}"><span class="amode-i">${SVG(d)}</span><span>${l}</span></button>`).join("")}</div>
     <label class="asearch">${SVG(MODE_SVG("search"))}<input type="search" id="foodSearch" placeholder="${to === "ing" ? "Ingrédient, marque…" : to === "pn" ? "Œufs, lentilles, cumin…" : "Aliment, plat, marque…"}" autocomplete="off" aria-label="Chercher"></label><div class="cats" id="foodCats"></div>`,
    `<div class="adone" id="addFoot"></div>`).replace('class="sheet has-f"', 'class="sheet has-f tall"');
  if (to === "ing") html = html.replace('data-act="close"', 'data-act="add-done"').replace('aria-label="Fermer">✕', 'aria-label="Retour au plat">' + BACK_SVG);
  openModal(html);
  const s = $("#foodSearch"); s.addEventListener("input", () => { addState.q = s.value; addState.sel = null; renderFoodList(); });
  renderFoodList();
}
// bottom of the add window: "Terminé" with the count, except while describing a meal: Estimer / Ajouter, or Annuler
function renderAddFoot() {
  const el = $("#addFoot"); if (!el) return;
  const A = addState, n = A.n || 0, C = A.ai;
  if (A.to === "meal" && (A.mode === "ai" || A.mode === "photo")) {
    const has = C && (C.items?.length || C.dishes?.length);
    const t = has ? [...C.items, ...C.dishes.map(d => per(ingTotal(d.ings), Math.max(1, num(d.serv, 1))))].reduce((a, x) => a + x.kcal, 0) : 0;
    el.innerHTML = `<button class="btn ghost adone-x" data-act="add-ai-cancel">Annuler</button>`
      + (has ? `<button class="btn primary adone-b" data-act="add-ai-add">Ajouter au ${esc(mealLabel(A.meal).toLowerCase())} · <span class="num">${r0(t)}</span> kcal</button>`
        : `<button class="btn primary adone-b" data-act="add-ai-go" ${C?.busy ? "disabled" : ""}>${C?.busy ? `<span class="spin" aria-hidden="true"></span> Claude estime…` : "✨ Estimer"}</button>`);
    return;
  }
  el.innerHTML = `<span class="adone-n num" id="addN" aria-label="Ajoutés" ${n ? "" : "hidden"}>${n}</span><button class="btn primary adone-b" data-act="add-done">Terminé</button>`;
}
function addDone() {
  if (addState.to === "ing") return DD ? ingAdded() : closeModal();
  if (addState.to === "base") { closeModal(); return renderBase(); }
  if (addState.to === "pn") { closeModal(); return renderPantry(); }
  const m = addState.back; if (m) openMeal(m); else closeModal();
}
function bumpAdd(k = 1) { addState.n = (addState.n || 0) + k; const el = $("#addN"); if (el) { el.hidden = !addState.n; el.textContent = addState.n; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); } }
// an Open Food Facts product → a food with a sensible portion: its serving, a small package (yogurt, bar…), a glass or 100 g
function offFood(r) {
  const sprout = !!r.sprout || SPROUTS.test(r.name || r.title || ""), liq = !sprout && !!(r.liquid || r.prepared), U = liq ? "ml" : "g";
  let g, label;
  if (sprout && !(r.sq > 0 && r.sq <= 50)) { g = 20; label = "1 poignée (20 g)"; }
  else if (r.sq > 0) { g = r.sq; const n = r.serving?.g > 0 ? Math.round(g / r.serving.g * 2) / 2 || 1 : 1, w = r.serving?.n || "portion"; label = `${fr(n)} ${n > 1 ? plural(w) : w} (${r0(g)} ${U})`; }
  else if (r.pack > 0 && r.pack <= 250) { g = r.pack; label = `1 ${liq ? "bouteille" : "unité"} (${r.pack} ${U})`; }
  else { g = liq ? 200 : 100; label = liq ? `1 verre (200 ml)` : "100 g"; }
  const k = g / 100;
  return { id: "off:" + r.ean, ean: r.ean, name: r.title || r.name, brand: r.brand || "", plabel: label, portion: (r.brand ? r.brand + ", " : "") + label, grams: g, ml: liq, pack: r.pack || 0, units: r.serving ? [r.serving] : [],
    kcal: r0(r.kcal * k), p: r1(r.p * k), g: r1(r.g * k), l: r1(r.l * k), fv: offFv(r, g), cat: "off", ...(r.mi ? { mi: r.mi } : {}) };
}
// an Open Food Facts product kept in the base foods (same barcode = same food, updated); returns its id
function offToBase(f, Q) {
  const g = Q && !Q.x ? r0(Q.amt) : num(f.grams), k = g / num(f.grams, 1), U = f.ml ? "ml" : "g";
  const label = Q && !Q.x ? (qCount(Q) && Q.u.k !== "pack" ? `${fr(r1(qShown(Q)))} ${qShown(Q) > 1 ? plural(Q.u.n) : Q.u.n} (${g} ${U})` : `${g} ${U}`) : f.plabel || f.portion;
  const name = f.brand && !lc(f.name).includes(lc(f.brand)) ? `${f.name} (${f.brand})` : f.name;
  const ex = baseFoods(true).find(x => x.ean && x.ean === f.ean), id = ex?.id || "b" + uid(), isOrig = FOODS.some(x => x.id === id);
  S.base[id] = { ...(S.base[id] || {}), name: name.slice(0, 120), portion: label.slice(0, 80), grams: g, cat: ex?.cat || "epi", kcal: r0(f.kcal * k), p: r1(f.p * k), g: r1(f.g * k), l: r1(f.l * k), fv: r1(num(f.fv) * k), ean: f.ean || "",
    ...(num(f.pack) ? { pack: r0(f.pack) } : {}), ...(f.units?.length ? { units: f.units } : {}), ...(f.ml ? { ml: true, unitSet: true } : {}), ...(f.mi ? { mi: f.mi } : {}), ...(isOrig ? {} : { custom: true }) };
  delete S.base[id].hidden;
  save(); renderBase(); return id;
}
// an ingredient for the dish being written; a product from Open Food Facts is kept in the base foods too
function ingFor(f) {
  if (String(f.id).startsWith("off:")) { const id = offToBase(f); return ingFromFood(baseFoods(true).find(x => x.id === id)); }
  return ingFromFood(f);
}
let offT = null, offCtl = null;
function offSearch(q) {
  const key = q.trim().toLowerCase();
  if (addState.off?.q === key) return;
  clearTimeout(offT); offCtl?.abort();
  if (key.length < 3 || !navigator.onLine) { addState.off = null; return; }
  addState.off = { q: key, busy: true, list: [] };
  offT = setTimeout(() => {
    offCtl = new AbortController();
    searchProducts(key, offCtl.signal).then(list => { if (addState.off?.q === key) addState.off = { q: key, list: list.map(offFood) }; })
      .catch(e => { if (addState.off?.q === key && e.name !== "AbortError") addState.off = { q: key, list: [], err: true }; })
      .finally(() => { if (addState.off?.q === key && !addState.sel && addState.mode === "search" && $("#foodList")) renderFoodList(); });
  }, 550);
}
// one row: icon, name, usual portion, kcal; tapping the row opens the quantity, the round + adds right away
// small marks next to a food, the same icons as the vitamins panel: each nutrient the portion brings for at least
// 15 % of the day's need, 🧂 when it brings a quarter of the salt maximum, plus sprouted and fermented.
// A dish adds up its ingredients for the part eaten. 4 marks at most (the strongest), then "+N".
const HT_MIN = .15, HT_SALT = .25, HT_MAX = 4;
const HT_SHARE = .25; // an ingredient shows a dish icon when it brings ≥ 25 % of it
const htagCache = new Map();
function htagsOfName(name) {
  const n = String(name || ""); if (htagCache.has(n)) return htagCache.get(n);
  const t = { germ: SPROUTS.test(n) || BEAN_SPROUTS.test(n), ferm: isFermented(n) };
  htagCache.set(n, t); return t;
}
// Open Food Facts values of the base foods, by id; rebuilt once per render
let miC = null;
const miById = () => miC || (queueMicrotask(() => { miC = null; }), miC = new Map(baseFoods(true).filter(f => f.mi).map(f => [f.id, f.mi])));
// what an eaten entry brings, for htags
function entryHt(e) { const dsh = dishOfEntry(e), a = entryAmount(e);
  return dsh ? { dish: dsh, k: num(e.qty, 1) / Math.max(1, num(dsh.serv, 1)) } : { g: a ? a.g0 * num(e.qty, 1) : 0, mi: e.mi }; }
// o: { g: grams eaten, mi: scanned values, src: base food id } or { dish, k: share of the dish eaten }
// o.ctx: { tot, max } of the whole dish, for one of its ingredients: it shows the dish's icons it brings a good share of
function htagTot(name, o = {}) {
  const tot = {}, fl = { germ: false, ferm: false };
  const add = (n, g, mi) => {
    const h = htagsOfName(n); fl.germ ||= h.germ; fl.ferm ||= h.ferm;
    if (!(g > 0)) return; const r = microRef(n), v = mi ? { ...(r || {}), ...mi } : r; if (!v) return;
    for (const [k] of MICRO) tot[k] = (tot[k] || 0) + num(v[k]) * g / 100;
  };
  const one = (n, o) => { const h = htagsOfName(n); fl.germ ||= h.germ; fl.ferm ||= h.ferm;
    if (o.dish?.ings?.length) for (const it of o.dish.ings) add(it.name, it.unit === "g" ? num(it.amount) * num(o.k, 1) : 0, it.src && miById().get(it.src));
    else add(n, num(o.g), o.mi || (o.src && miById().get(o.src))); };
  // o.parts: [[name, o], …] summed together (a whole meal)
  if (o.parts) for (const [n, po] of o.parts) one(n, po); else one(name, o);
  return { tot, fl };
}
function htags(name, o = {}) {
  const { tot, fl } = htagTot(name, o), c = o.ctx, on = [];
  for (const [k, label, , ref, icon, max] of MICRO) { const v = tot[k] || 0, p = v / ref, lim = max === "max" ? HT_SALT : HT_MIN;
    const ok = c ? (c.tot[k] || 0) / ref >= lim && v > 0 && (p >= lim || v >= c.tot[k] * HT_SHARE || v >= c.max[k]) : p >= lim;
    if (ok) on.push(max === "max" ? { icon, label: "Très salé", s: 9 } : { icon, label, s: p }); }
  if (fl.ferm) on.push({ icon: "🫙", label: "Fermenté", s: .5 });
  if (fl.germ) on.push({ icon: "🌱", label: "Graines germées", s: .5 });
  if (!on.length) return "";
  on.sort((a, b) => b.s - a.s);
  const more = Math.max(0, on.length - HT_MAX), shown = on.slice(0, HT_MAX);
  const lab = esc(on.map(x => x.label).join(", "));
  return `<span class="htags" ${o.noTap ? `role="img"` : `role="button" tabindex="0" data-act="help" data-ht="${esc(on.map(x => x.icon + " " + x.label).join("|"))}"`} aria-label="${lab}">${shown.map(x => x.icon).join("")}${more ? `<span class="htags-n">+${more}</span>` : ""}</span>`;
}
function foodRow(f, K, add = true) {
  const k = kindOf(f, K), g0 = num(f.grams) || entryAmount(f)?.g0 || 0, ml = isMl(f.name, f.ml, f.unitSet) || /\d\s*ml\b/.test(f.portion || "");
  const xu = !g0 && !k.dish ? xUnit(f) : null, q0 = num(f.lastQ, 1) || 1, one = xu?.cnt && q0 === 1, q = one ? xu.g : q0;
  const amt = one ? `1 ${xu.n}` : q !== 1 ? (g0 ? fmtSize(g0 * q, ml) : xTxt(q, f)) : f.portion;
  const sub = (k.dish?.ings?.length ? `${k.dish.ings.length} ingrédients · ` : "") + amt;
  return `<div class="frow${k.dish ? " is-dish" : ""}${add ? "" : " no-add"}">
    <button class="frow-m" data-act="pick" data-id="${esc(f.id)}">${foodAva(k)}<span class="frow-t"><span class="nm">${isFavF(f.name) ? `<span class="fav-s" aria-label="Favori">⭐</span> ` : ""}${esc(f.name)}${k.dish ? PLAT_TAG : ""}</span><span class="mac"><span class="mac-t">${esc(sub)}</span>${htags(f.name, k.dish ? { noTap: 1, dish: k.dish, k: q / Math.max(1, num(k.dish.serv, 1)) } : { noTap: 1, g: g0 ? g0 * q : 0, mi: f.mi, src: f.id })}</span></span><span class="k num">${r0(f.kcal * q)}<small> kcal</small></span></button>
    ${add ? `<button class="frow-add" data-act="quick-add" data-id="${esc(f.id)}" aria-label="Ajouter ${esc(f.name)}">${PLUS_SVG}</button>` : `<span class="frow-ed" aria-hidden="true">›</span>`}</div>`;
}
function addCats(q) {
  const A = addState;
  if (A.to === "ing") return [["all", "Tout"], ...CATS.filter(([c]) => c !== "recent" && c !== "mes"), ["produits", "Produits scannés"], ["plats", "Mes plats"]];
  if (A.to === "pn") return [...(pnIngNames().length ? [["mine", "Dans mes plats"]] : []), ["all", "Tout"], ...BASE_CATS.filter(([c]) => c !== "plat")];
  if (A.to === "base") return [["all", "Tout"], ...(baseFoods().some(f => isFavF(f.name)) ? [["fav", "⭐ Favoris"]] : []), ...BASE_CATS];
  return [["pour", "Pour ce repas"], ...(allFoods().some(f => isFavF(f.name)) ? [["fav", "⭐ Favoris"]] : []), ["mes", "Mes plats"]];
}
function addList(q) {
  const A = addState, byName = (a, b) => a.name.localeCompare(b.name);
  if (A.to === "ing") { const all = ingSources(); return q ? searchFoods(all, A.q) : all.filter(f => A.cat === "all" || (A.cat === "produits" ? !!f.ean : f.cat === A.cat)).sort(byName); }
  if (A.to === "pn") {
    const mine = pnIngNames(), base = baseFoods().filter(f => f.cat !== "plat"), seen = new Set();
    const src = q ? [...mine, ...base] : A.cat === "mine" ? mine : base.filter(f => A.cat === "all" || f.cat === A.cat);
    return src.filter(f => { const n = norm(f.name); if ((q && !n.includes(q)) || seen.has(n)) return false; seen.add(n); return true; }).sort(byName);
  }
  if (A.to === "base") { const all = baseFoods(); return q ? searchFoods(all, A.q) : all.filter(f => A.cat === "all" || (A.cat === "fav" ? isFavF(f.name) : f.cat === A.cat)).sort(byName); }
  if (!q && A.cat === "fav") return allFoods().filter(f => isFavF(f.name));
  if (!q && (A.cat === "pour" || A.cat === "hab" || A.cat === "recent")) { const seen = new Set(); return [...habitFoods(A.meal), ...recentFoods()].filter(f => { const n = lc(f.name); if (seen.has(n)) return false; seen.add(n); return true; }).slice(0, 40); }
  if (q) return searchFoods([...recentFoods(), ...allFoods()], A.q);
  if (A.cat === "mes") return sortDishesFor(Object.entries(S.foods), A.meal).map(([id, f]) => ({ ...f, id: "mes:" + id, cat: "mes" }));
  return A.cat === "recent" ? recentFoods() : allFoods().filter(f => f.cat === A.cat);
}
function renderFoodList() {
  const el = $("#foodList"); if (!el) return;
  qtyStep(el, false);
  const A = addState, ai = A.mode === "ai" || A.mode === "photo";
  $$("#modalRoot .amode").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === A.mode)));
  const cats = A.mode === "cats";
  $("#foodSearch").closest(".asearch").hidden = ai || cats; $("#foodCats").hidden = ai || cats;
  renderAddFoot();
  if (ai) return renderAddAi();
  if (cats) return renderAddCats();
  const q = norm(A.q.trim()), K = kindMaps(), list = addList(q);
  $("#foodCats").innerHTML = addCats(q).map(([c, l]) => `<button class="chip" data-act="cat" data-cat="${c}" aria-pressed="${!q && A.cat === c}">${l}</button>`).join("");
  if (q) offSearch(A.q); else A.off = null;
  const O = A.off, mine = new Set(list.map(f => norm(f.name))), offL = (O?.list || []).filter(f => !mine.has(norm(f.name)));
  const offHtml = !q || !O ? "" : `<div class="off-h"><span class="label">Open Food Facts</span>${O.busy ? `<span class="spin" aria-hidden="true"></span>` : ""}</div>`
    + (O.busy ? "" : offL.length ? offL.map(f => A.to === "pn" ? pnRow(f, K) : foodRow(f, K)).join("") : `<p class="muted small">${O.err ? "Open Food Facts ne répond pas." : "Aucun produit trouvé."}</p>`);
  const typed = A.q.trim(), more = A.to === "pn" ? (typed && !pnIn(typed) ? `<button class="linkbtn add-new" data-act="pnp-add" data-n="${esc(typed)}">＋ Ajouter « ${esc(typed)} »</button>` : "")
    : A.to === "ing" ? `<button class="linkbtn add-new" data-act="ing-new">＋ Créer « ${esc(typed || "un ingrédient")} » avec les valeurs du paquet</button>`
    : A.to === "base" ? `<button class="linkbtn add-new" data-act="base-new-typed">＋ Saisir ${typed ? "« " + esc(typed) + " »" : "un aliment"} à la main</button>`
    : `<button class="linkbtn add-new" data-act="new-dish-from-add">${ic("pot")} Créer un plat${typed ? " « " + esc(typed) + " »" : ""}</button>`;
  el.innerHTML = (list.length ? list.slice(0, q ? 30 : 120).map(f => A.to === "pn" ? pnRow(f, K) : foodRow(f, K, A.to !== "base")).join("")
    : !q ? `<p class="muted small">${A.cat === "mes" ? "Pas encore de plat enregistré." : A.cat === "pour" ? "Cherche un aliment : il apparaîtra ici la prochaine fois." : "Rien ici."}</p>` : "")
    + offHtml + more;
}
// "Catégories": first Aliments or Plats (two big tiles), then that side's category tiles, then the foods or dishes of the one you touch
const CKIND = { food: ["food", "Aliments", "🥕"], dish: ["dish", "Recettes", "📖"] };
const kindHead = k => `<div class="dcat-h"><button class="icobtn" data-act="add-ckind" data-c="" aria-label="Aliments ou recettes" title="Aliments ou recettes">${BACK_SVG}</button><span class="dcat-t"><span aria-hidden="true">${CKIND[k][2]}</span> ${CKIND[k][1]}</span></div>`;
function renderAddCats() {
  const A = addState, el = $("#foodList"), all = Object.entries(S.foods).filter(([id]) => A.to !== "ing" || id !== DD?.id), foods = baseFoods().filter(f => !S.foods[f.id]);
  if (!A.ckind) {
    el.innerHTML = `<div class="ctiles ckinds">${ctile(CKIND.food, foods.length, "add-ckind", "aliment")}${ctile(CKIND.dish, all.length, "add-ckind", "recette")}</div>`;
    return;
  }
  if (A.ckind === "food") {
    const K = kindMaps();
    if (A.fcat && fcatInfo(A.fcat)) {
      const list = foods.filter(f => inFCat(f, A.fcat)).sort((a, b) => isFavF(b.name) - isFavF(a.name) || a.name.localeCompare(b.name));
      el.innerHTML = catHead(A.fcat, "add-fcat", "", fcatInfo) + (list.length ? list.slice(0, 200).map(f => foodRow(f, K)).join("") : `<p class="muted small">Aucun aliment dans cette catégorie.</p>`);
      return;
    }
    const tiles = [...(foods.some(f => isFavF(f.name)) ? [fcatInfo("fav")] : []), ...foodCats(), fcatInfo("all")].map(c => [c, foods.filter(f => inFCat(f, c[0])).length]).filter(([, n]) => n);
    el.innerHTML = kindHead("food") + `<div class="ctiles">${tiles.map(([c, n]) => ctile(c, n, "add-fcat", "aliment")).join("")}</div>`;
    return;
  }
  if (A.ccat && catInfo(A.ccat)) {
    const K = kindMaps(), list = sortDishesFor(all.filter(([, f]) => inCat(f, A.ccat)), A.meal).map(([id, f]) => ({ ...f, id: "mes:" + id, cat: "mes" }));
    el.innerHTML = catHead(A.ccat, "add-ccat") + (list.length ? list.map(f => foodRow(f, K)).join("") : `<p class="muted small">Aucun plat dans cette catégorie.</p>`);
    return;
  }
  const tiles = [...catTiles(), catInfo("all")].map(c => [c, all.filter(([, f]) => inCat(f, c[0])).length]).filter(([, n]) => n);
  el.innerHTML = kindHead("dish") + (tiles.length ? `<div class="ctiles">${tiles.map(([c, n]) => ctile(c, n, "add-ccat")).join("")}</div>` : `<p class="muted small">Pas encore de plat enregistré.</p>`);
}
// "Photo" / "Étiquette" and "Décrire": Claude reads the photo or the text, you check, then it goes in
function renderAddAi() {
  const A = addState, C = A.ai || (A.ai = { items: [], text: "" }), el = $("#foodList"), photo = A.mode === "photo";
  if (A.to === "pn") {
    const nf = C.files?.length || 0;
    el.innerHTML = `<div class="aai">
      <textarea id="aiText" placeholder="Ex. Frigo : 6 œufs, skyr, tofu fumé, épinards. Placard : lentilles corail, riz.">${esc(C.text)}</textarea>
      <input type="file" id="aiPhoto" accept="image/*" multiple hidden>
      <div class="aai-r"><label class="btn${nf ? " soft" : ""}" for="aiPhoto">${SVG(MODE_SVG("photo"))} ${nf ? `${nf} photo${nf > 1 ? "s" : ""} ✓` : "Photos"}</label>${nf ? `<button class="btn ghost sm" data-act="add-ai-nophoto" aria-label="Retirer les photos">✕</button>` : ""}
        <button class="btn primary" data-act="add-ai-go" ${C.busy ? "disabled" : ""}>${C.busy ? `<span class="spin" aria-hidden="true"></span> Claude regarde…` : "✨ Créer la liste"}</button>${helpQ("pnai")}</div>
      ${C.err ? `<p class="note" role="status">${esc(C.err)}</p>` : ""}</div>`;
    $("#aiText").oninput = e => { C.text = e.target.value; };
    $("#aiPhoto").onchange = e => { C.files = [...e.target.files].slice(0, 4); renderAddAi(); };
    return;
  }
  // ingredient or base food: a text, the label (read as a package) or a photo of the food itself, kept apart
  if (A.to !== "meal") {
    el.innerHTML = `<div class="aai">
      <textarea id="aiText" placeholder="${A.to === "ing" ? "Ex. 30 g de graines de courge" : "Ex. 1 yaourt grec 0 % (150 g)"}">${esc(C.text)}</textarea>
      ${aiPhotoInputs()}
      <div class="aai-r aai-ph"><button class="btn" data-act="add-label">${SVG(MODE_SVG("photo"))} Étiquette</button><button class="btn${C.file ? " soft" : ""}" data-act="add-ai-phmenu" aria-expanded="${!!C.phMenu}">${SVG(MODE_SVG("photo"))} ${C.file ? "Aliment ✓" : "Aliment"}</button>${C.file ? `<button class="btn ghost sm" data-act="add-ai-nophoto" aria-label="Retirer la photo">✕</button>` : ""}</div>
      ${aiPhotoMenu(C)}
      <div class="aai-r"><button class="btn primary" data-act="add-ai-go" ${C.busy ? "disabled" : ""}>${C.busy ? `<span class="spin" aria-hidden="true"></span> Claude cherche…` : A.to === "ing" ? "✨ Ajouter au plat" : "✨ Remplir avec Claude"}</button>${helpQ("baseai")}</div>
      ${C.err ? `<p class="note">${esc(C.err)}</p>` : ""}</div>`;
    $("#aiText").oninput = e => { C.text = e.target.value; };
    bindAiPhoto(C);
    return;
  }
  C.dishes ||= [];
  const dv = d => per(ingTotal(d.ings), Math.max(1, num(d.serv, 1)));
  el.innerHTML = `<div class="aai">
    <textarea id="aiText" placeholder="Ex. une assiette de pâtes au pesto avec du parmesan, une pomme">${esc(C.text)}</textarea>
    ${aiPhotoInputs()}
    <div class="aai-r"><button class="btn${C.file ? " soft" : ""}" data-act="add-ai-phmenu" aria-expanded="${!!C.phMenu}">${SVG(MODE_SVG("photo"))} ${C.file ? "Photo ✓" : "Photo"}</button>${C.file ? `<button class="btn ghost sm" data-act="add-ai-nophoto" aria-label="Retirer la photo">✕</button>` : ""}
      ${C.items.length || C.dishes.length ? `<button class="btn" data-act="add-ai-go" ${C.busy ? "disabled" : ""}>${C.busy ? `<span class="spin" aria-hidden="true"></span> Claude estime…` : "✨ Estimer à nouveau"}</button>` : ""}${helpQ("meal")}</div>
    ${aiPhotoMenu(C)}
    ${C.err ? `<p class="note">${esc(C.err)}</p>` : ""}
    ${C.items.length || C.dishes.length ? `<div class="est">${C.dishes.map((d, i) => { const v = dv(d); return `<div class="est-item est-dish"><button class="est-open" data-act="add-ai-dish" data-i="${i}" aria-label="Voir et modifier ${esc(d.name)}"><b>${esc(d.name)}</b><span class="muted small">${d.ings.length} ingrédient${d.ings.length > 1 ? "s" : ""}${d.save ? " · gardé dans mes plats" : ""} · <u>modifier</u></span></button><span class="num small">${r0(v.kcal)} kcal · <b style="color:var(--prot)">${fr(r1(v.p))} g P</b></span><button class="btn ghost sm" data-act="add-ai-ddel" data-i="${i}" aria-label="Retirer ${esc(d.name)}">✕</button></div>`; }).join("")}
      ${C.items.map((x, i) => `<div class="est-item"><span><b>${esc(x.name)}</b><br><span class="muted small">${esc(x.portion)}</span></span><span class="num small">${x.kcal} kcal · <b style="color:var(--prot)">${fr(x.p)} g P</b></span><button class="btn ghost sm" data-act="add-ai-del" data-i="${i}" aria-label="Retirer ${esc(x.name)}">✕</button></div>`).join("")}
      ${C.comment ? `<p class="note">${esc(C.comment)}</p>` : ""}</div>` : ""}</div>`;
  $("#aiText").oninput = e => { C.text = e.target.value; };
  bindAiPhoto(C); renderAddFoot();
}
// one photo for "Décrire": taken now or picked from the gallery (same mini-menu as a dish's photo)
const aiPhotoInputs = () => `<input type="file" id="aiPhoto" accept="image/*" hidden><input type="file" id="aiPhotoCam" accept="image/*" capture="environment" hidden>`;
const aiPhotoMenu = C => C.phMenu ? `<div class="dphoto-adds"><label class="dphoto-add" for="aiPhotoCam">📷 Prendre une photo</label><label class="dphoto-add" for="aiPhoto">🖼️ Galerie</label></div>` : "";
function bindAiPhoto(C) {
  $("#aiPhoto").onchange = $("#aiPhotoCam").onchange = e => { const f = e.target.files[0]; if (f) { C.file = f; C.phMenu = false; } renderAddAi(); };
}
async function addAiGo() {
  const A = addState, C = A.ai; if (!C || C.busy) return;
  if (!C.text.trim() && !C.file && !C.files?.length) return $("#aiText")?.focus();
  C.busy = true; C.err = ""; renderAddAi();
  try {
    if (A.to === "pn") {
      const r = await (await AI()).fillPantry(S.settings.apiKey, { text: C.text.trim(), files: C.files || [], tags: PN_TAGS });
      const list = [...pantry()], have = new Set(list.map(x => norm(x.n))); let n = 0;
      for (const it of r.items || []) { const nm = String(it.name || "").trim().slice(0, 60); if (!nm || have.has(norm(nm))) continue; have.add(norm(nm)); list.push({ id: uid(), n: nm, t: it.tag }); n++; }
      S.settings.pantry = list; save(); renderPantry(); if (n) bumpAdd(n);
      C.err = `${n} produit${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""}.${r.comment ? " " + r.comment : ""}`; C.text = ""; C.files = [];
    } else if (A.to === "ing") {
      const r = await (await AI()).estimateIngredient(S.settings.apiKey, { text: C.text.trim(), files: C.file ? [C.file] : [] });
      if (DD && addState === A) { DD.ings.push(ingFromClaude(r)); bumpAdd(); toast(r.name + " ajouté au plat"); C.text = ""; C.file = null; }
    } else if (A.to === "base") {
      const r = await (await AI()).estimateFood(S.settings.apiKey, { text: C.text.trim(), files: C.file ? [C.file] : [], cats: BASE_CATS });
      if (addState === A) { C.busy = false; return openBase(null, r); }
    } else {
      const r = await (await AI()).estimateMeal(S.settings.apiKey, { text: C.text.trim(), files: C.file ? [C.file] : [], prefs: S.settings.prefs });
      C.items = (r.items || []).slice(0, 15).map(x => ({ name: String(x.name).slice(0, 120), portion: String(x.portion).slice(0, 120), kcal: r0(x.kcal), p: r1(x.p), g: r1(x.g), l: r1(x.l), fv: Math.max(0, r1(x.fv || 0)) }));
      C.dishes = (r.dishes || []).slice(0, 6).map(d => ({ name: String(d.name).slice(0, 80), serv: 1, save: false, ings: (d.ingredients || []).filter(x => num(x.grams) > 0).map(ingFromClaude) })).filter(d => d.ings.length);
      // the photo taken becomes the dish's photo (one dish: no doubt which plate it shows)
      if (C.dishes.length === 1 && !C.items.length && r.comment) C.dishes[0].note = String(r.comment).trim();
      if (C.file && C.dishes.length === 1) try { C.dishes[0].photo = await dishThumb(C.file); } catch { /* unreadable photo */ }
      C.comment = r.comment; if (!C.items.length && !C.dishes.length) C.err = "Aucun aliment reconnu. Précise un peu la description.";
      // one dish and nothing else: straight to the dish screen
      else if (C.dishes.length === 1 && !C.items.length && addState.ai === C) { C.busy = false; return openAiDish(0); }
    }
  } catch (e) { C.err = await aiMessage(e); }
  C.busy = false; if (addState.ai === C && (addState.mode === "ai" || addState.mode === "photo")) renderAddAi();
}
// a dish estimated by Claude opens in the dish screen: ingredients can be changed, and it can be kept in "Mes plats"
function openAiDish(i) {
  const A = addState, C = A.ai, d = C.dishes[i], m = A.meal;
  DD = { id: null, name: d.name, portion: d.portion || "", serv: d.serv || 1, ings: d.ings, manual: { kcal: 0, p: 0, g: 0, l: 0, fv: 0 }, ean: "", recipe: "", photo: d.photo || "", note: d.note || "", url: "", types: d.types || (m === "pdj" ? ["pdj"] : m === "gouter" ? ["gouter"] : ["repas"]), tips: [], msg: "", imp: null, aiOpen: false,
    claude: { meal: m, C, i, save: !!d.save, multi: C.dishes.length + C.items.length > 1 } };
  showDish();
}
function backToAi(meal, C) { openAdd(meal, true); addState.mode = "ai"; addState.ai = C; renderFoodList(); }
function dishBackToAi() { const c = DD.claude; DD = null; try { localStorage.removeItem("dishDraft"); } catch { /* blocked */ } backToAi(c.meal, c.C); }
function addAiDish(meal, d) {
  const serv = Math.max(1, num(d.serv, 1));
  const rec = dishRecord({ name: d.name, portion: d.portion || (serv === 1 ? "1 portion" : ""), serv, ings: d.ings, manual: {}, photo: d.photo, note: d.note, types: d.types, recipe: "", partG: d.partG });
  const w = num(d.partG) > 0 ? num(d.partG) : d.ings.every(it => it.unit === "g") ? d.ings.reduce((a, it) => a + num(it.amount), 0) / serv : 0;
  if (d.save) { const old = Object.entries(S.foods).find(([, f]) => lc(f.name) === lc(rec.name)); S.foods[old ? old[0] : "d" + uid()] = { ...(old ? old[1] : { created: Date.now() }), ...rec }; save(); }
  addEntry(meal, { ...rec, grams: w ? r0(w) : 0 }, 1);
  if (!d.save) { const en = day().entries.at(-1); en.dish = { name: rec.name, ings: clone(d.ings), serv, photo: rec.photo, note: rec.note }; saveDay(); renderAll(); }
}
function claudeDishOk() {
  const c = DD.claude; if (!DD.name.trim()) { $("#dName").focus(); return; }
  const d = c.C.dishes[c.i];
  Object.assign(d, { name: DD.name.trim(), ings: DD.ings, serv: DD.serv, photo: DD.photo, note: DD.note, portion: DD.portion, partG: DD.partG, types: DD.types, save: !!$("#ddKeep")?.checked });
  DD = null; try { localStorage.removeItem("dishDraft"); } catch { /* blocked */ }
  if (c.multi) return backToAi(c.meal, c.C);
  addAiDish(c.meal, d); addState.ai = null; toast(d.name + (d.save ? " ajouté et gardé dans tes plats" : " ajouté")); addDone();
}
// quantity step of the "add to a meal" sheet
function pickState(f) {
  const bf = baseFoods(true).find(x => x.name.toLowerCase() === String(f.name).toLowerCase());
  const unitSet = f.unitSet || bf?.unitSet, mlSet = f.unitSet ? f.ml : bf?.unitSet ? bf.ml : f.ml;
  const a = num(f.grams) > 0 ? { g0: num(f.grams), ml: unitSet ? !!mlSet : !!f.ml || /\d\s*(ml|cl|l)(?![a-zà-ÿœ])/i.test(f.portion || "") || LIQUID.test(f.name) || DRINKY.test(f.name) } : (dpw => dpw?.set ? dpw : entryAmount({ portion: f.portion, name: f.name, ml: mlSet, unitSet }) || dpw)(dishPartWeight(f));
  const lq = num(f.lastQ, 1) || 1;
  // counted by the piece ("2 fruits"): adding starts from one piece unless it was taken otherwise last time; editing keeps what was eaten
  if (!a) { const u = xUnit(f); return { f, x: true, amt: u.cnt && !f.edit && lq === 1 ? u.g : lq, u, units: [], per: { kcal: f.kcal, p: f.p, g: f.g, l: f.l, fv: f.fv || 0 } }; }
  const g0 = a.g0, ml = a.ml, pack = num(f.pack) || num(bf?.pack) || 0;
  const pieces = ml ? [] : unitsOf({ portion: f.portion, units: [...(f.units || []), ...(bf?.units || [])] }).filter(u => !/^(portion|bol|verre|part)$/i.test(u.n)).map(u => ({ k: "u", n: u.n, g: u.g }));
  const plain = /^\s*\d+(?:[.,]\d+)?\s*(g|ml|cl|l)\s*$/i.test(f.portion || "");
  let port = pieces.find(u => Math.abs(u.g - g0) < 0.6) || (plain ? null : { k: "u", n: a.part ? "part" : /\bbol\b/i.test(f.portion || "") ? "bol" : /\bverre\b/i.test(f.portion || "") ? "verre" : "portion", g: g0 });
  // only the units that make sense: ml for drinks, no "portion" next to a real piece, nothing but parts and grams for a dish
  const dsh = kindOf(f).dish, isDish = !!a.part || !!dsh, drink = ml || (!isDish && (LIQUID.test(f.name) || DRINKY.test(f.name)));
  // a home dish is eaten by the part: "1 part (1/6)" rather than "1 portion"
  const dishServ = dsh?.ings?.length ? Math.max(1, num(dsh.serv, 1)) : 0;
  if (isDish) port = port ? { ...port, n: "part" } : { k: "u", n: "part", g: g0 };
  const showPort = port && !pieces.includes(port) && !(port.n === "portion" && pieces.length);
  const units = [{ k: "g", n: "g", g: 1 }, ...(drink ? [{ k: "ml", n: "ml", g: 1 }] : []), ...pieces, ...(showPort ? [port] : []), ...(pack ? [{ k: "pack", n: ml ? "bouteille" : "paquet", g: pack }] : [])];
  // the unit shown first: a piece (saucisse, tranche…) when the amount is a whole number of them, else the portion, else grams
  const amt = g0 * lq, fits = u => { const nn = amt / u.g; return nn >= 0.5 && Math.abs(nn * 2 - Math.round(nn * 2)) < 0.02; };
  const u = [...pieces, ...(showPort ? [port] : [])].find(fits) || units.find(x => x.k === (ml ? "ml" : "g"));
  return { f, x: false, g0, ml, amt, u, units, pack, dishServ, noPack: !pack && (isDish || num(f.fv) > 0 || !(f.ean || bf?.ean)), per: { kcal: f.kcal / g0, p: f.p / g0, g: f.g / g0, l: f.l / g0, fv: (f.fv || 0) / g0 } };
}
// weight of one part of a home dish, when every ingredient is in grams or ml
function dishPartWeight(f) {
  const d = String(f.id || "").startsWith("mes:") ? S.foods[String(f.id).slice(4)] : Object.values(S.foods).find(x => lc(x.name) === lc(f.name));
  if (num(d?.partG) > 0) return { g0: num(d.partG), ml: false, part: true, set: true };
  const w = dishAutoPart(d);
  return w > 0 ? { g0: r0(w), ml: false, part: true } : null;
}
// part weight from the ingredients (all in grams), else 0
function dishAutoPart(d) {
  if (!d?.ings?.length || d.ings.some(it => it.unit !== "g")) return 0;
  return d.ings.reduce((a, it) => a + num(it.amount), 0) / Math.max(1, num(d.serv, 1));
}
// one entry in a meal from a quantity state
function addFromQ(meal, Q) {
  const f = Q.f, qty = Math.round((Q.x ? Q.amt : Q.amt / Q.g0) * 1000) / 1000; if (!(qty > 0)) return false;
  addEntry(meal, { ...f, ...(Q.x ? {} : { grams: Q.g0, ml: Q.ml }), pack: Q.pack || 0 }, qty);
  if (Q.unitSet) { const en = day().entries.at(-1); en.unitSet = true; en.ml = Q.ml; rememberUnit(f.name, Q.ml); saveDay(); }
  if (Q.pack && Q.packNew) { const bf = baseFoods(true).find(x => lc(x.name) === lc(f.name)); if (bf) { S.base[bf.id] = { ...(S.base[bf.id] || {}), pack: Q.pack }; save(); } }
  return true;
}
const amtTxt = Q => Q.x ? (Q.u.cnt ? `${fr(r1(qShown(Q)))} ${qWord(Q)}` : `×${fr(Q.amt)}`) : qCount(Q) ? `${fr(r1(qShown(Q)))} ${qShown(Q) > 1 ? plural(Q.u.n) : Q.u.n}` : fmtSize(Q.amt, Q.ml);
function renderPickQty() {
  const Q = addState.sel, el = $("#foodList"); if (!Q || !el) return;
  qtyStep(el, true);
  const f = Q.f, k = kindOf(f), to = addState.to;
  Q.render = renderPickQty;
  el.innerHTML = `<div class="iq">
    <button class="icobtn back-l" data-act="pick-back" aria-label="Retour" title="Retour">${BACK_SVG}</button>
    <span class="iq-h">${foodAva(k)}<span class="iq-t"><b class="iq-n">${esc(f.name)}${k.dish ? PLAT_TAG : ""}</b><span class="muted small">${Q.x ? (Q.u.cnt ? `${r0(Q.per.kcal * Q.u.g)} kcal / ${esc(Q.u.n)}` : esc(f.portion)) : Q.dishServ > 1 ? `Recette en ${Q.dishServ} parts` : `${r0(Q.per.kcal * 100 * (Q.u?.k === "ml" ? Q.u.g : 1))} kcal / 100 ${Q.ml ? "ml" : "g"}`}</span></span>${foodStar(f.name)}</span>
    ${qtyHtml("pk", Q)}
    <button class="btn primary big" data-act="pick-add">${to === "ing" ? "Ajouter au plat" : to === "base" ? "Ajouter à mes aliments" : "Ajouter"} · <span class="num" id="pkK"></span> kcal</button></div>`;
  qtyWire("pk", () => { $("#pkK").textContent = r0(qVals(Q).kcal); });
}
// quantity state of a food picked in the add window, for where it goes
function pickFor(f) {
  if (addState.to !== "ing") return pickState(f);
  const it = String(f.id).startsWith("off:") ? ingFromFood({ ...f, id: "" }) : ingFromFood(f), Q = ingQ(it);
  Q.f = f; Q.it = it; return Q;
}
// the picked ingredient with its amount, into the dish
function ingFromQ(Q) {
  const it = String(Q.f.id).startsWith("off:") ? ingFor(Q.f) : Q.it;
  it.amount = Q.amt;
  if (!Q.x) { it.u = Q.u.k === "u" ? { n: Q.u.n, g: Q.u.g } : null; it.ml = Q.u.k === "ml"; if (it.ml) it.dens = Q.u.g; }
  return it;
}
const findFood = id => [...(addState.off?.list || []), ...(addState.to === "ing" ? ingSources() : addState.to === "base" ? baseFoods() : [...habitFoods(addState.meal), ...recentFoods(), ...allFoods()])].find(f => f.id === id);

/* ---------- edit an entry of a meal (same quantity picker) ---------- */
let EE = null;
function openEntryEdit(id) {
  const e = day().entries.find(x => x.id === id); if (!e) return;
  const a = entryAmount(e);
  EE = { id, meal: e.meal, Q: pickState({ edit: true, name: e.name, portion: e.portion, kcal: e.kcal, p: e.p, g: e.g, l: e.l, fv: e.fv || 0, ...(a ? { grams: a.g0, ml: a.ml } : {}), unitSet: e.unitSet, pack: e.pack, lastQ: e.qty }) };
  openModal(sheet(mealLabel(e.meal), `<div id="eeBody"></div>`).replace('data-act="close"', 'data-act="ee-back"').replace('aria-label="Fermer">✕', 'aria-label="Retour au repas">' + BACK_SVG), () => { EE = null; });
  renderEntryEdit();
}
function renderEntryEdit() {
  const el = $("#eeBody"), e = EE && day().entries.find(x => x.id === EE.id); if (!el || !e) return;
  const Q = EE.Q, k = kindOf(e), dsh = dishOfEntry(e);
  Q.render = renderEntryEdit;
  el.innerHTML = `<div class="iq">
    <span class="iq-h">${foodAva(dsh ? { dish: dsh } : k)}<span class="iq-t"><b class="iq-n">${esc(e.name)}${dsh ? PLAT_TAG : ""}</b><span class="muted small">${Q.x ? (Q.u.cnt ? `${r0(Q.per.kcal * Q.u.g)} kcal / ${esc(Q.u.n)}` : esc(e.portion)) : Q.dishServ > 1 ? `Recette en ${Q.dishServ} parts` : `${r0(Q.per.kcal * 100)} kcal / 100 ${Q.ml ? "ml" : "g"}`}</span></span>${foodStar(e.name)}</span>
    ${isDef(e) ? `<div class="ee-pin"><span>📌 Ce jour seulement</span>${helpQ("pinday")}<button class="btn sm" data-act="ms-repl" data-id="${e.id}">⇄ Remplacer</button></div>` : ""}
    ${qtyHtml("ee", Q)}
    <div class="iq-foot"><button class="btn ghost danger" data-act="ee-del">${TRASH_SVG} Retirer</button><button class="btn primary big" data-act="ee-save">Enregistrer · <span class="num" id="eeK"></span> kcal</button></div></div>`;
  qtyWire("ee", () => { $("#eeK").textContent = r0(qVals(Q).kcal); });
}
// a pinned food swapped for something else on this day only: the pin stays and comes back the next day
function replaceForDay(id) {
  const dd = ensureDay(), i = dd.entries.findIndex(x => x.id === id), en = dd.entries[i]; if (!en) return;
  const m = en.meal; dd.entries.splice(i, 1); dd.defDone = { ...(dd.defDone || {}), [m]: 1 }; MS.open = null; saveDay(); renderAll();
  const key = S.date;
  openMeal(m); openAdd(m);
  toast(en.name + " retiré pour ce jour", ["Annuler", () => { const d2 = S.days[key]; if (!d2 || d2.entries.some(x => x.id === en.id)) return; d2.entries.splice(Math.min(i, d2.entries.length), 0, en); saveDay(); renderAll(); renderMealSheet(); }]);
}
function saveEntryEdit() {
  const d = ensureDay(), e = EE && d.entries.find(x => x.id === EE.id), m = EE?.meal; if (!e) return;
  const Q = EE.Q, qty = Math.round((Q.x ? Q.amt : Q.amt / Q.g0) * 1000) / 1000;
  if (!(qty > 0)) { d.entries = d.entries.filter(x => x !== e); toast(e.name + " retiré"); }
  else {
    e.qty = qty;
    if (!Q.x) { e.g0 = Q.g0; if (Q.unitSet) { e.ml = Q.ml; e.unitSet = true; e.portion = String(e.portion).replace(e.ml ? /(\d)\s*g(?![a-zà-ÿœ])/ : /(\d)\s*ml\b/, e.ml ? "$1 ml" : "$1 g"); rememberUnit(e.name, e.ml); } else e.ml = Q.ml; }
    if (Q.pack) { e.pack = Q.pack; if (Q.packNew) { const bf = baseFoods(true).find(x => lc(x.name) === lc(e.name)); if (bf) S.base[bf.id] = { ...(S.base[bf.id] || {}), pack: Q.pack }; } }
  }
  saveDay(); openMeal(m); renderAll();
}

/* ---------- dish editor (Yazio-style: a dish = ingredients with quantities) ---------- */
// Ingredient: { name, unit: "g" | "x", amount, portion (for "x"), b: values per gram ("g") or per portion ("x") }
let DD = null;
const ingVals = it => { const k = num(it.amount); return { kcal: it.b.kcal * k, p: it.b.p * k, g: it.b.g * k, l: it.b.l * k, fv: (it.b.fv || 0) * k }; };
const ingTotal = ings => ings.reduce((a, it) => { const v = ingVals(it); return { kcal: a.kcal + v.kcal, p: a.p + v.p, g: a.g + v.g, l: a.l + v.l, fv: a.fv + v.fv }; }, { kcal: 0, p: 0, g: 0, l: 0, fv: 0 });
// coloured dots next to an ingredient that brings a big share (≥ 15 %) of the dish's protein, carbs or fat
const MAC_DOT = [["p", "--prot", "protéines"], ["g", "--carb", "glucides"], ["l", "--fat", "lipides"]];
function ingDots(ings, i) {
  if (!ings || ings.length < 2) return "";
  const tot = ingTotal(ings), v = ingVals(ings[i]);
  const on = MAC_DOT.filter(([k]) => tot[k] >= 3 && v[k] / tot[k] >= 0.15);
  return on.length ? `<span class="mdots" role="img" aria-label="Grosse part des ${on.map(x => x[2]).join(" et des ")} du plat" title="Grosse part des ${on.map(x => x[2]).join(" et des ")} du plat">${on.map(([, c]) => `<i style="background:var(${c})"></i>`).join("")}</span>` : "";
}
const LIQUID = /^(lait|cr[eè]me|huile|jus|vin|bi[eè]re|soda|sirop|vinaigre|coulis|soupe|boisson|bouillon|eau|velout[eé]|smoothie)\b/i;
const density = name => /huile/i.test(name) ? 0.92 : /lait(?! de coco)/i.test(name) ? 1.03 : 1;
const ingFactor = it => it.u ? it.u.g : it.ml ? it.dens || 1 : 1;
const ingQty = it => it.amount / ingFactor(it);
const ingLabel = it => it.unit === "g" ? (it.u ? `${fr(ingQty(it))} ${it.u.n} (${r0(it.amount)} g)` : it.ml ? `${r0(ingQty(it))} ml` : `${r0(it.amount)} g`) : xTxt(it.amount, { portion: it.portion, name: it.name });
const fr = n => String(r1(n)).replace(".", ",");
const per = (t, n) => ({ kcal: t.kcal / n, p: t.p / n, g: t.g / n, l: t.l / n, fv: t.fv / n });
// "3 morceaux (30 g)" → { n: "morceau", g: 10 } ; "½ (150 g)" → { n: "pièce", g: 300 }
function parseUnit(portion) {
  const m = String(portion || "").match(/^\s*(\d+(?:[.,]\d+)?|½|¼)?\s*([^\d(]*?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*g\s*\)/i);
  if (!m) return null;
  const count = m[1] === "½" ? 0.5 : m[1] === "¼" ? 0.25 : m[1] ? num(m[1].replace(",", ".")) : 1, g = num(m[3].replace(",", ".")) / (count || 1);
  let n = m[2].trim();
  if (!n || /^(moyen|moyenne|petit|petite|gros|grosse|grand|grande)$/i.test(n)) n = "pièce";
  else if (count > 1) n = n.replace(/aux$/, "au").replace(/([^s])s$/, "$1");
  return g > 0 ? { n: n.slice(0, 30), g: r1(g) } : null;
}
const plural = n => /[sxz]$/.test(n) ? n : n.replace(/eau$/, "eaux") + (/eaux$/.test(n.replace(/eau$/, "eaux")) ? "" : "s");
function unitsOf(f) {
  const out = [], seen = new Set();
  for (const u of [parseUnit(f.portion), ...(f.units || [])]) if (u && u.g > 0 && !seen.has(u.n)) { seen.add(u.n); out.push(u); }
  return out;
}
function ingFromFood(f) {
  const src = f.id && !String(f.id).startsWith("mes:") ? { src: f.id } : {};
  if (f.per100) return { name: f.name, unit: "g", amount: num(f.grams, 100), ...src, units: f.units || [], b: { kcal: f.per100.kcal / 100, p: f.per100.p / 100, g: f.per100.g / 100, l: f.per100.l / 100, fv: num(f.fv) / num(f.grams, 100) } };
  if (f.grams > 0) { const k = 1 / f.grams, liq = LIQUID.test(f.name) || /\d\s*(ml|cl|l)(?![a-zà-ÿœ])/.test(f.portion || ""), units = unitsOf(f), pu = parseUnit(f.portion);
    return { name: f.name, unit: "g", amount: f.grams, ...src, units, ...(liq ? { ml: true, dens: density(f.name) } : pu ? { u: pu } : {}), b: { kcal: f.kcal * k, p: f.p * k, g: f.g * k, l: f.l * k, fv: (f.fv || 0) * k } }; }
  return { name: f.name, unit: "x", amount: 1, portion: f.portion || "1 portion", b: { kcal: f.kcal, p: f.p, g: f.g, l: f.l, fv: f.fv || 0 } };
}
const ingFromClaude = x => ({ name: String(x.name).slice(0, 80), unit: "g", amount: Math.max(0, r0(x.grams)), ...(LIQUID.test(x.name) ? { ml: true, dens: density(x.name) } : {}), b: { kcal: x.kcal100 / 100, p: x.p100 / 100, g: x.g100 / 100, l: x.l100 / 100, fv: Math.max(0, x.fv100 || 0) / 100 } });
const ingsForClaude = ings => ings.map(it => `${ingLabel(it)} ${it.name}`).join(", ");
function dishVals() { return DD.ings.length ? per(ingTotal(DD.ings), Math.max(1, DD.serv)) : DD.manual; }

function dishState(id, presetName) {
  const f = id ? S.foods[id] : null;
  return { id, name: f?.name || presetName || "", portion: f?.portion || "", serv: f?.serv || 1, partG: f?.partG || "", ings: clone(f?.ings || []),
    manual: { kcal: f?.kcal || 0, p: f?.p || 0, g: f?.g || 0, l: f?.l || 0, fv: f?.fv || 0 }, ean: f?.ean || "", recipe: f?.recipe || "", photo: f?.photo || "", note: f?.note || "", url: f?.url || "", types: f ? typesOf(f) : [], tips: clone(f?.tips || []), msg: "", imp: null, aiOpen: !f };
}
function openDish(id, presetName) { DD = dishState(id, presetName); showDish(); }
// a copy to make a variation: everything is kept (photo too), under a new name; nothing is created until "Enregistrer".
// From the editor it copies what is on screen; from the list (long press), the saved dish.
function dupDish(id) {
  const src = DD?.id === id ? DD : S.foods[id] ? dishState(id) : null; if (!src) return;
  const base = src.name.trim().replace(/\s*\(variante(?: \d+)?\)$/i, ""), names = new Set(Object.values(S.foods).map(f => lc(f.name)));
  let name = `${base} (variante)`; for (let i = 2; names.has(lc(name)); i++) name = `${base} (variante ${i})`;
  DD = { ...src, ings: clone(src.ings), tips: clone(src.tips || []), types: [...(src.types || [])], manual: { ...src.manual }, id: null, copyOf: id, name, msg: "", top: false, busy: false, imp: null, aiOpen: false, typeOpen: false };
  showDish();
}
// photo → small JPEG (max 480 px) so it fits in the phone's local storage and in backups
async function dishThumb(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const k = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  } finally { URL.revokeObjectURL(url); }
}
function productToBase(f, grams) {
  return { name: f.name, portion: f.portion || (grams ? grams + " g" : "1 portion"), grams: grams || 0, cat: f.cat && f.cat !== "mes" ? f.cat : "epi", kcal: r0(f.kcal), p: r1(f.p), g: r1(f.g), l: r1(f.l), fv: f.fv || 0, ...(f.ean ? { ean: f.ean } : {}), custom: true };
}
// each ingredient change is kept in "Mes plats" right away (a provisional name until it has one), so leaving loses nothing
function dishAutoSave() {
  if (!DD || DD.claude || !DD.ings.length) return;
  const nid = DD.id || "d" + uid(), old = S.foods[nid] || { created: Date.now() }, first = !DD.id;
  const name = DD.name.trim() || old.name || `Plat sans nom du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
  if (old.name && lc(old.name) !== lc(name)) keepDishInDays(old); else if (old.name) keepDishInDays(old, TODAY());
  S.foods[nid] = { ...old, ...dishRecord({ ...DD, name }) };
  if (old.name && lc(old.name) === lc(name)) syncTodayDish(old, S.foods[nid]);
  DD.id = nid; DD.auto = true; save(); renderDishes();
  try { localStorage.removeItem("dishDraft"); } catch { /* blocked */ }
  if (first) toast("Plat enregistré dans Mes plats");
}
function ingAdded() {
  dishAutoSave(); showDish();
  requestAnimationFrame(() => { const rows = $$("#dishEd .ing"), last = rows[rows.length - 1]; (last || $("#dishEd .ing-add"))?.scrollIntoView({ block: "center" }); });
}
function showDish() {
  openModal(sheet(DD.claude ? "Ton plat" : DD.id ? "Modifier le plat" : DD.copyOf ? "Variante du plat" : "Nouveau plat", `<div id="dishEd" class="dished"></div>`));
  renderDishEd();
}
function renderDishSum() {
  const pg = $("#dPartG"); if (pg) pg.placeholder = (w => w > 0 ? String(r0(w)) : "")(dishAutoPart(DD));
  const el = $("#dishSum"); if (!el) return;
  const v = dishVals(), t = DD.ings.length ? ingTotal(DD.ings) : null;
  const m = (val, unit, lab, c) => `<span><b class="num" style="color:${c}">${fr(val)}${unit}</b><span class="muted">${lab}</span></span>`;
  el.innerHTML = `<div class="ds-row"><div class="ds-k"><b class="num">${r0(v.kcal)}</b><span class="muted">kcal / part</span></div>
    <div class="ds-m">${m(v.p, " g", "prot.", "var(--prot)")}${m(v.g, " g", "gluc.", "var(--carb)")}${m(v.l, " g", "lip.", "var(--fat)")}${m(v.fv, "", "fruits/lég.", "var(--ok)")}</div></div>
    ${macroStack(v.p, v.g, v.l)}
    ${t ? `<span class="muted small num">Recette entière : ${r0(t.kcal)} kcal · ${r0(t.p)} g de protéines${DD.serv > 1 ? `, ÷ ${DD.serv} parts` : ""}</span>` : ""}`;
  DD.ings.forEach((it, i) => { const k = $("#ingk" + i); if (k) k.textContent = r0(ingVals(it).kcal) + " kcal"; });
  const ok = $("#ddCOk"); if (ok && DD.claude && !DD.claude.multi) ok.textContent = `Ajouter au ${mealLabel(DD.claude.meal).toLowerCase()} · ${r0(v.kcal)} kcal`;
}
function typeSummary() { return DD.types.length ? DD.types.map(t => dishType(t)[2] + " " + dishType(t)[1]).join(", ") : `<span class="muted">Choisir (petit-déj, plat, dessert…)</span>`; }
function renderDishEd() {
  const el = $("#dishEd"); if (!el || !DD) return;
  const isProduct = !!DD.ean && !DD.ings.length, legacy = !DD.ings.length && !DD.ean && !!DD.id, hasIngs = DD.ings.length > 0, K = kindMaps();
  // same layout as "Décrire" when adding to a meal: text, Photo, one big button, the explanation in "?"
  const aiBox = (open) => `<details class="ai-edit" ${open ? "open" : ""}><summary>${hasIngs ? "✏️ Modifier la recette avec Claude" : "📝 Créer la recette avec Claude"}</summary>
      <div class="aai"><textarea id="dAiText" placeholder="${hasIngs ? "Ex. j'ajoute 100 g de feta, 3 œufs au lieu de 4" : "Ex. ma quiche poireaux-saumon : 1 pâte brisée, 3 œufs, 20 cl de crème, 200 g de saumon fumé, 2 poireaux, 50 g de gruyère. On la coupe en 6."}">${esc(DD.aiText || "")}</textarea>
      <input type="file" id="dAiPhoto" accept="image/*" hidden>
      <div class="aai-r"><label class="btn${DD.aiFile ? " soft" : ""}" for="dAiPhoto">${SVG(MODE_SVG("photo"))} ${DD.aiFile ? "Photo ✓" : "Photo"}</label>${DD.aiFile ? `<button class="btn ghost sm" data-act="dd-ai-nophoto" aria-label="Retirer la photo">✕</button>` : ""}
        <button class="btn primary" data-act="dd-ai" ${DD.aiBusy ? "disabled" : ""}>${DD.aiBusy ? `<span class="spin" aria-hidden="true"></span> Claude prépare…` : hasIngs ? "✨ Appliquer" : "✨ Créer la liste"}</button>${helpQ(hasIngs ? "ddai2" : "ddai")}</div></div>
    </details>`;
  el.innerHTML = `${DD.top && DD.msg ? `<p class="dtop ${DD.busy ? "busy" : ""}" role="status">${DD.busy ? `<span class="spin" aria-hidden="true"></span>` : ""}<span>${esc(DD.msg)}</span></p>` : ""}
    <div class="dhead"><div class="dphoto-t">${ph(DD.photo) ? `<button class="dphoto-i" data-act="dd-photo-menu" aria-expanded="${!!DD.phMenu}" aria-label="Changer la photo"><img src="${esc(ph(DD.photo))}" alt="Photo du plat"></button><button class="dphoto-x" data-act="dd-photo-del" aria-label="Retirer la photo">✕</button>`
      : `<button class="dphoto-e" data-act="dd-photo-menu" aria-expanded="${!!DD.phMenu}" aria-label="Ajouter une photo">${SVG(MODE_SVG("photo"))}<span>Photo</span></button>`}
      <input type="file" id="dPhoto" accept="image/*" hidden><input type="file" id="dPhotoCam" accept="image/*" capture="environment" hidden></div>
    <input type="text" id="dName" class="dname" value="${esc(DD.name)}" placeholder="${DD.id && !DD.name && S.foods[DD.id] ? esc(S.foods[DD.id].name) : "Nom du plat"}" aria-label="Nom du plat"></div>
    ${DD.phMenu ? `<div class="dphoto-adds"><label class="dphoto-add" for="dPhotoCam">📷 Prendre une photo</label><label class="dphoto-add" for="dPhoto">🖼️ Galerie</label></div>` : ""}
    ${isProduct ? "" : `<details class="tsel" ${DD.typeOpen ? "open" : ""}><summary><span class="muted small">Catégories</span><span id="tselTxt">${typeSummary()}</span><span class="tsel-c" aria-hidden="true">▾</span></summary>
      <div class="tsel-list">${dishTypes().map(([t, l, i]) => `<label class="tsel-o"><input type="checkbox" data-type="${t}" ${DD.types.includes(t) ? "checked" : ""}><span>${i} ${l}</span></label>`).join("")}</div></details>`}
    <div class="ds-top">
      <div class="field"><label for="dPortion">Nom d'une part <span class="muted">(facultatif)</span></label><input type="text" id="dPortion" value="${esc(DD.portion)}" placeholder="${isProduct ? "1 pot (125 g)" : `1 part (1/${DD.serv})`}"></div>
      ${isProduct ? "" : `<div class="field ds-pg"><label for="dPartG">Poids d'une part <span class="muted">(g)</span>${helpQ("partg")}</label><input type="number" id="dPartG" inputmode="decimal" min="0" step="1" value="${num(DD.partG) > 0 ? DD.partG : ""}" placeholder="${(w => w > 0 ? r0(w) : "")(dishAutoPart(DD))}"></div>`}
      ${isProduct ? "" : `<div class="field"><label>Parts</label><div class="stepper"><button data-act="dd-serv" data-d="-1" aria-label="Une part de moins">−</button><span class="num">${DD.serv}</span><button data-act="dd-serv" data-d="1" aria-label="Une part de plus">+</button></div></div>`}
    </div>
    <div class="dsum" id="dishSum" ${hasIngs || isProduct || legacy ? "" : "hidden"}></div>
    ${isProduct || legacy ? `<div class="form-grid">
      ${[["kcal", "kcal / portion", 1], ["p", "Protéines (g)", 0.1], ["g", "Glucides (g)", 0.1], ["l", "Lipides (g)", 0.1], ["fv", "Fruits et légumes (portions)", 0.5]].map(([k, l, st]) => `<div class="field"><label for="dm_${k}">${l}</label><input type="number" id="dm_${k}" data-mk="${k}" step="${st}" min="0" inputmode="decimal" value="${DD.manual[k] || 0}"></div>`).join("")}
    </div>` : ""}
    ${DD.id && (isProduct || legacy) ? `<div class="tobase"><span class="muted small">C'est un simple aliment (un paquet, un ingrédient) plutôt qu'une recette ?</span><button class="btn soft sm" data-act="dd-to-base">Déplacer dans les aliments de base</button></div>` : ""}
    ${legacy ? `<p class="note">Ce plat a été créé avant les ingrédients : ses valeurs sont saisies à la main. Ajoute ses ingrédients pour qu'elles se calculent toutes seules${DD.recipe ? ", ou laisse Claude le décomposer" : ""}.</p>
      ${DD.recipe ? `<button class="btn soft sm" data-act="dd-split" style="justify-self:start">✨ Décomposer en ingrédients avec Claude</button>` : ""}` : ""}
    ${!isProduct && !hasIngs && !legacy ? aiBox(!!DD.aiNewOpen) : ""}
    ${isProduct ? "" : `<div class="ing-h"><h3>Ingrédients${hasIngs ? ` <span class="muted">(${DD.ings.length})</span>` : ""}</h3><span class="muted small">recette entière</span></div>
    <div class="inglist">${DD.ings.map((it, i) => `<div class="ing ing2">
        <button class="ing-m" data-act="ie-open" data-i="${i}" aria-label="${esc(it.name)} : changer la quantité">${foodAva(kindOf({ name: it.name }, K))}<span class="ing-n"><b>${esc(it.name)}${ingDots(DD.ings, i)}</b><span class="muted small num">${esc(ingLabel(it))}</span></span>
        <span class="ing-k num" id="ingk${i}"></span></button>
        <button class="ing-x" data-act="dd-del-ing" data-i="${i}" aria-label="Retirer ${esc(it.name)}">✕</button></div>`).join("")}
      <button class="ing-add" data-act="dd-add-ing">＋ Ajouter un ingrédient</button></div>`}
    ${!isProduct && hasIngs ? aiBox(DD.aiOpen) : ""}
    ${DD.msg && !DD.top ? `<p class="note">${esc(DD.msg)}</p>` : ""}
    ${DD.note ? noteHtml(DD.note, true) : ""}
    ${DD.tips?.length && !DD.imp ? tipsHtml(DD.tips, true) : ""}
    ${!isProduct && (hasIngs || legacy) ? `<div class="boost">${DD.imp ? dishImpHtml() : `<div class="boost-h"><span class="boost-i">💪</span><span><b>Booster les protéines</b><br><span class="muted small">Claude garde ta recette et propose 1 à 3 astuces discrètes (graines, skyr, pain complet…).</span></span></div>
      <button class="btn boost-b" data-act="dd-imp">Voir les astuces de Claude</button>`}</div>` : ""}
    ${DD.url ? `<a class="dd-src" href="${esc(DD.url)}" target="_blank" rel="noopener">🔗 <span>Recette d'origine<span class="muted small">${esc(hostOf(DD.url))}</span></span><span aria-hidden="true">↗</span></a>` : ""}
    ${DD.id ? `<div class="dd-links"><button class="linkbtn" data-act="dish-dup" data-id="${esc(DD.id)}">${SVG('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>')} Dupliquer</button>${hasIngs ? `<span class="dd-share"><button class="linkbtn" data-act="dish-share">${SVG(SHARE_ICO)} Partager</button>${helpQ("dishshare")}</span>` : ""}<button class="linkbtn danger" data-act="dish-del" data-id="${esc(DD.id)}">${TRASH_SVG} Supprimer</button></div>` : ""}
    ${DD.claude ? `<div class="dfoot dfoot-c"><label class="dd-keep"><input type="checkbox" id="ddKeep" ${DD.claude.save ? "checked" : ""}> Enregistrer dans mes plats</label><button class="btn primary" id="ddCOk" data-act="dd-claude-ok">${DD.claude.multi ? "OK" : `Ajouter au ${esc(mealLabel(DD.claude.meal).toLowerCase())} · ${r0(dishVals().kcal)} kcal`}</button></div>`
      : `<div class="dfoot"><button class="btn primary" data-act="dd-save">Enregistrer</button></div>`}`;
  $("#dName").oninput = e => { DD.name = e.target.value; };
  $("#dPortion").oninput = e => { DD.portion = e.target.value; };
  if ($("#dPartG")) $("#dPartG").oninput = e => { DD.partG = e.target.value; };
  $$("#dishEd [data-type]").forEach(cb => cb.onchange = () => { DD.types = dishTypes().map(([t]) => t).filter(t => t === cb.dataset.type ? cb.checked : DD.types.includes(t)); $("#tselTxt").innerHTML = typeSummary(); });
  const ts = $("#dishEd details.tsel"); if (ts) ts.ontoggle = () => { DD.typeOpen = ts.open; };
  $$("#dishEd [data-mk]").forEach(inp => inp.oninput = () => { DD.manual[inp.dataset.mk] = Math.max(0, num(inp.value)); renderDishSum(); });
  $$("#dishEd [data-ing]").forEach(inp => inp.oninput = () => { const it = DD.ings[num(inp.dataset.ing)]; it.amount = Math.max(0, num(inp.value)) * ingFactor(it); renderDishSum(); });
  $$("#dishEd [data-unit]").forEach(sel => sel.onchange = () => {
    const i = num(sel.dataset.unit), it = DD.ings[i], v = sel.value;
    if (v === "new") { DD.unitNew = i; renderDishEd(); return $("#unN").focus(); }
    it.u = v.startsWith("u") ? it.units[num(v.slice(1))] : null; it.ml = v === "ml"; if (it.ml && !it.dens) it.dens = density(it.name);
    renderDishEd();
  });
  $("#dPhoto").onchange = $("#dPhotoCam").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try { DD.photo = await dishThumb(file); DD.phMenu = false; if (DD.auto) dishAutoSave(); renderDishEd(); } catch { toast("Impossible de lire cette photo."); }
  };
  $("#dName").onchange = () => { if (DD.auto) dishAutoSave(); };
  const aiPh = $("#dAiPhoto"); if (aiPh) aiPh.onchange = e => { DD.aiFile = e.target.files[0] || null; renderDishEd(); };
  const aiTx = $("#dAiText"); if (aiTx) aiTx.oninput = e => { DD.aiText = e.target.value; };
  const det = $("#dishEd details.ai-edit"); if (det) det.ontoggle = () => { if (hasIngs) DD.aiOpen = det.open; else DD.aiNewOpen = det.open; };
  renderDishSum();
}
function dishImpHtml() {
  const r = DD.imp;
  if (r.loading) return `<p class="muted small">✨ Claude cherche des astuces…</p>`;
  if (r.error) return `<p class="note">${esc(r.error)}</p><button class="btn soft sm" data-act="dd-imp">Réessayer</button>`;
  const before = dishVals(), after = per(ingTotal(r.ings), Math.max(1, r.servings));
  return `<div class="impbox"><b>✨ ${esc(r.name)}</b>${beforeAfter({ k: before.kcal, p: before.p, fv: before.fv }, { k: after.kcal, p: after.p, fv: after.fv })}${changesHtml(r.changes)}
    <p class="muted small">${esc(r.comment)}</p>
    <div class="actions"><button class="btn primary sm" data-act="dd-imp-use">Appliquer à ma recette</button><button class="btn sm" data-act="dd-imp-keep">Garder ces astuces</button><button class="btn sm" data-act="dd-imp-new">En faire un nouveau plat</button><button class="btn ghost sm" data-act="dd-imp">Autres astuces</button><button class="btn ghost sm" data-act="dd-imp-close">Fermer</button></div></div>`;
}
async function dishAi(mode) {
  if (DD.aiBusy) return;
  const text = mode === "split" ? `${DD.name} : ${DD.recipe}` : (DD.aiText || "").trim(), file = mode === "split" ? null : DD.aiFile;
  if (!text && !file) { $("#dAiText")?.focus(); return; }
  DD.msg = "Claude prépare la liste d'ingrédients…"; if (mode !== "split") DD.aiBusy = true; renderDishEd();
  const d0 = DD;
  const current = mode !== "split" && DD.ings.length ? { name: DD.name, servings: DD.serv, ingredients: ingsForClaude(DD.ings) } : null;
  try {
    const r = await (await AI()).createDish(S.settings.apiKey, { text, files: file ? [file] : [], current, servings: mode === "split" ? DD.serv : null, prefs: S.settings.prefs });
    if (DD !== d0) return;
    DD.name = DD.name || r.name; if (!current && mode !== "split") DD.name = r.name;
    DD.serv = Math.max(1, r0(r.servings)) || DD.serv; DD.portion = r.portion || DD.portion; DD.ings = r.ingredients.map(ingFromClaude);
    if (!current) DD.note = String(r.comment || "").trim();
    DD.msg = (current ? r.comment + " " : "") + "Vérifie les quantités puis enregistre."; DD.aiOpen = false;
    if (mode !== "split") { DD.aiText = ""; DD.aiFile = null; }
  } catch (e) { const m = await aiMessage(e); if (DD !== d0) return; DD.msg = m; }
  DD.aiBusy = false;
  renderDishEd();
}
async function dishImprove() {
  if (!DD.name.trim()) { $("#dName").focus(); return; }
  DD.imp = { loading: true }; renderDishEd();
  const v = dishVals(), d0 = DD;
  try {
    const r = await (await AI()).improveDish(S.settings.apiKey, { dish: { name: DD.name, servings: DD.serv, ingredients: DD.ings.length ? ingsForClaude(DD.ings) : DD.recipe, parPortion: { kcal: r0(v.kcal), p: r1(v.p), g: r1(v.g), l: r1(v.l) } }, prefs: S.settings.prefs });
    if (DD !== d0) return;
    DD.imp = { ...r, ings: r.ingredients.map(ingFromClaude), servings: Math.max(1, r0(r.servings)) || DD.serv };
  } catch (e) { const m = await aiMessage(e); if (DD !== d0) return; DD.imp = { error: m }; }
  renderDishEd();
}

/* ---------- import a Markdown file of recipes (format: public/recettes-modele.md). Read on the phone, no AI. ---------- */
const IMPR = { list: [], sel: new Set(), msg: "" };
function findBaseFood(name) {
  const n = norm(name).replace(/\(.*?\)/g, "").trim(), all = baseFoods(true);
  return all.find(f => norm(f.name) === n) || all.find(f => norm(f.name).replace(/\(.*?\)/g, "").trim() === n)
    || all.filter(f => n.includes(norm(f.name).replace(/\(.*?\)/g, "").trim()) || norm(f.name).startsWith(n)).sort((a, b) => b.name.length - a.name.length)[0];
}
// one parsed recipe → a dish record (+ warnings)
function buildImported(r) {
  const warn = [...r.warn], ings = [];
  for (const row of r.rows) {
    const q = row.q || { amount: 0 }, ml = !!q.ml, dens = ml ? density(row.name) : 1;
    let b = null, extra = {};
    if (row.vals) { const k = 1 / 100 / dens; b = { kcal: row.vals.kcal * k, p: row.vals.p * k, g: row.vals.g * k, l: row.vals.l * k, fv: Math.max(0, row.vals.fv ?? 0) * k }; }
    else {
      const f = findBaseFood(row.name), it = f && f.grams > 0 || f?.per100 ? ingFromFood(f) : null;
      if (it) { b = it.b; extra = it.src ? { src: it.src, units: it.units || [] } : {}; warn.push(`« ${row.name} » : valeurs reprises de « ${f.name} »`); }
      else { b = { kcal: 0, p: 0, g: 0, l: 0, fv: 0 }; warn.push(`« ${row.name} » : valeurs inconnues, comptées 0 (à compléter dans le plat)`); }
    }
    ings.push({ name: row.name, unit: "g", amount: r1(q.amount * dens), ...extra, ...(ml ? { ml: true, dens } : q.u ? { u: q.u, units: [q.u] } : {}), b });
  }
  const rec = dishRecord({ name: r.name, serv: r.serv, portion: r.portion, ings, manual: {}, recipe: "", photo: "", url: r.url, types: r.types, tips: r.tips });
  return { rec, warn, photo: r.photo, tips: r.tips.length };
}
const dishByName = name => Object.entries(S.foods).find(([, f]) => !f.ean && norm(f.name) === norm(name))?.[0];
function openImport(mode) {
  IMPR.list = []; IMPR.sel = new Set(); IMPR.msg = ""; IMPR.mode = mode || IMPR.mode || "link";
  openModal(sheet("Importer des recettes", `<div id="recBody" class="rec-in"></div><div id="impBody"></div>`,
    `<div class="seg two" id="impSeg" role="group" aria-label="Importer depuis"><button data-act="imp-mode" data-m="link">🔗 Un lien</button><button data-act="imp-mode" data-m="file">📂 Un fichier</button></div>`).replace(/class="sheet[^"]*"/, m => m.slice(0, -1) + ' tall"'));
  renderImportMode();
}
function renderImportMode() {
  const link = IMPR.mode === "link";
  $$("#impSeg [data-m]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === IMPR.mode)));
  $("#recBody").hidden = !link; $("#impBody").hidden = link;
  if (link) { renderRecipes(); } else renderImport();
}
function renderImport() {
  const el = $("#impBody"); if (!el) return;
  const items = IMPR.list;
  el.innerHTML = `<div class="imp-intro"><p class="small">Prépare sur ton ordinateur un fichier de recettes avec Claude, puis importe-le ici d'un coup.${helpQ("imprec")}</p>
      <div class="row" style="gap:8px"><a class="btn sm" href="./recettes-modele.md" download="recettes-recompo.md">⬇️ Modèle à remplir</a><a class="btn ghost sm" href="./recettes-modele.md" target="_blank" rel="noopener">Voir le modèle</a></div></div>
    <div class="imp-src"><label class="btn primary" for="impFile">📂 Choisir le fichier (.md ou .txt)</label><input type="file" id="impFile" accept=".md,.markdown,.txt,text/markdown,text/plain" hidden>
      <details ${items.length ? "" : ""}><summary class="small">ou coller le texte du fichier</summary><textarea id="impText" placeholder="## Nom de la recette&#10;Portions : 4&#10;…"></textarea><button class="btn sm" data-act="imp-read">Lire le texte</button></details></div>
    ${IMPR.msg ? `<p class="note">${esc(IMPR.msg)}</p>` : ""}
    ${items.length ? `<div class="imp-h"><b>${items.length} recette${items.length > 1 ? "s" : ""} trouvée${items.length > 1 ? "s" : ""}</b><button class="linkbtn" data-act="imp-all">${IMPR.sel.size === items.length ? "Tout décocher" : "Tout cocher"}</button></div>
      <div class="imp-list">${items.map((x, i) => { const r = x.rec, ex = dishByName(r.name); return `<label class="imp-i">
        <input type="checkbox" data-imp="${i}" ${IMPR.sel.has(i) ? "checked" : ""}>
        <span><b>${esc(r.name)}</b>${ex ? ` <span class="tag">existe déjà : sera remplacé</span>` : ""}
          <span class="muted small num">${r.serv} part${r.serv > 1 ? "s" : ""} · ${r.ings.length} ingrédients · par part : ${r0(r.kcal)} kcal · <b style="color:var(--prot)">${fr(r.p)} g prot.</b>${r.fv ? ` · ${fr(r.fv)} 🥦` : ""}</span>
          ${x.tips ? `<span class="small" style="color:var(--accent)">💡 ${x.tips} astuce${x.tips > 1 ? "s" : ""}</span>` : ""}
          ${x.warn.length ? `<span class="imp-w small">${x.warn.map(esc).join("<br>")}</span>` : ""}</span></label>`; }).join("")}</div>
      <button class="btn primary" data-act="imp-go" ${IMPR.sel.size ? "" : "disabled"}>Importer ${IMPR.sel.size} recette${IMPR.sel.size > 1 ? "s" : ""}</button>` : ""}`;
  $("#impFile").onchange = async e => { const f = e.target.files[0]; if (f) readImport(await f.text()); };
  el.onchange = e => { const c = e.target.closest("[data-imp]"); if (!c) return; const i = +c.dataset.imp; c.checked ? IMPR.sel.add(i) : IMPR.sel.delete(i); renderImport(); };
}
async function readImport(text) {
  const { parseRecipes } = await import("./recipeImport.js");
  const parsed = parseRecipes(text);
  IMPR.list = parsed.map(buildImported);
  // new recipes ticked; ones that already exist left for you to choose
  IMPR.sel = new Set(IMPR.list.map((x, i) => dishByName(x.rec.name) ? -1 : i).filter(i => i >= 0));
  IMPR.msg = parsed.length ? "" : "Aucune recette trouvée. Chaque recette commence par « ## Nom », avec un tableau d'ingrédients (voir le modèle).";
  renderImport();
}
async function runImport() {
  const todo = [...IMPR.sel].sort((a, b) => a - b).map(i => IMPR.list[i]), photos = [];
  for (const x of todo) {
    const id = dishByName(x.rec.name) || "d" + uid(), old = S.foods[id] || {};
    S.foods[id] = { ...old, ...x.rec, photo: old.photo || undefined };
    if (x.photo && !old.photo) photos.push([id, x.photo]);
  }
  save(); closeModal(); BS.view = "mine"; renderAll();
  toast(`${todo.length} recette${todo.length > 1 ? "s" : ""} importée${todo.length > 1 ? "s" : ""}`);
  for (const [id, u] of photos) { const ph = await photoFromUrl(u); if (ph && S.foods[id]) { S.foods[id].photo = ph; save(); renderDishes(); } }
}

// saved tips (from an imported file, or kept from Claude's suggestions)
const noteHtml = (note, del) => `<div class="dtips dnote"><div class="dtips-h"><b>💬 L'avis de Claude</b>${del ? `<button class="icobtn sm" data-act="dd-note-del" aria-label="Effacer l'avis de Claude" title="Effacer">${TRASH_SVG}</button>` : ""}</div><p>${esc(note)}</p></div>`;
const tipsHtml = (tips, del) => tips?.length ? `<div class="dtips"><div class="dtips-h"><b>💡 Astuces pour ce plat</b>${del ? `<button class="icobtn sm" data-act="dd-tips-del" aria-label="Effacer les astuces" title="Effacer">${TRASH_SVG}</button>` : ""}</div>${changesHtml(tips)}<span class="muted small">Gains en protéines par part. Elles ne sont pas comptées dans les valeurs du plat.</span></div>` : "";
function dishRecord(src) {
  const ings = src.ings, serv = Math.max(1, src.serv), v = ings.length ? per(ingTotal(ings), serv) : src.manual;
  return { name: src.name.trim().slice(0, 120), portion: (src.portion || "").trim().slice(0, 80) || (src.ean ? "1 portion" : `1 part (1/${serv})`), serv, ings,
    kcal: r0(v.kcal), p: r1(v.p), g: r1(v.g), l: r1(v.l), fv: r1(v.fv), recipe: ings.length ? ingsForClaude(ings).slice(0, 3000) : src.recipe, photo: src.photo || undefined, note: src.note || undefined, url: src.url || undefined, types: src.types?.length ? src.types : undefined, type: undefined, tips: src.tips?.length ? src.tips : undefined, partG: num(src.partG) > 0 ? r1(num(src.partG)) : undefined };
}
function saveDish() {
  if (!DD.name.trim() && DD.auto && S.foods[DD.id]) DD.name = S.foods[DD.id].name;
  if (!DD.name.trim()) { $("#dName").focus(); return; }
  const nid = DD.id || "d" + uid(), old = S.foods[nid] || { created: Date.now() };
  try { localStorage.removeItem("dishDraft"); } catch { /* blocked */ }
  if (old.name && lc(old.name) !== lc(DD.name.trim())) keepDishInDays(old);
  // the days before today keep the recipe as it was; today takes the new values
  else if (old.name) keepDishInDays(old, TODAY());
  S.foods[nid] = { ...old, ...dishRecord(DD) };
  if (old.name && lc(old.name) === lc(S.foods[nid].name)) syncTodayDish(old, S.foods[nid]);
  DD = null; save(); closeModal(); renderAll(); toast("Plat enregistré");
}

/* ---------- ingredient picker ---------- */
const ING = { q: "", cat: "all" };
function openIngNew() {
  const nm = String(ING.q || "").trim(), cats = CATS.filter(([c]) => c !== "recent" && c !== "mes" && c !== "plat");
  let html = sheet("Nouvel ingrédient", `
    <p class="muted small">Recopie les valeurs <b>pour 100 g</b> (au dos du paquet, ou sur ciqual.anses.fr). L'ingrédient est aussi gardé dans tes aliments de base.</p>
    <div class="field"><label for="inName">Nom</label><input type="text" id="inName" value="${esc(nm.charAt(0).toUpperCase() + nm.slice(1))}" placeholder="Ex. Brocoli"></div>
    <span class="label">Pour 100 g</span>
    <div class="form-grid">
      <div class="field"><label for="inK">kcal</label><input type="number" id="inK" inputmode="decimal" min="0"></div>
      <div class="field"><label for="inP">Protéines (g)</label><input type="number" id="inP" step="0.1" inputmode="decimal" min="0"></div>
      <div class="field"><label for="inG">Glucides (g)</label><input type="number" id="inG" step="0.1" inputmode="decimal" min="0"></div>
      <div class="field"><label for="inL">Lipides (g)</label><input type="number" id="inL" step="0.1" inputmode="decimal" min="0"></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="inQ">Quantité dans la recette (g)</label><input type="number" id="inQ" step="5" inputmode="numeric" min="0" value="100"></div>
      <div class="field"><label for="inCat">Catégorie</label><select id="inCat">${cats.map(([c, l]) => `<option value="${c}">${l}</option>`).join("")}</select></div>
    </div>
    <label class="row small" style="gap:8px;flex-wrap:nowrap"><input type="checkbox" id="inFv" style="flex:0 0 auto;width:20px;height:20px"> <span>C'est un fruit ou un légume (compte dans les 5 par jour)</span></label>
    <div class="actions"><button class="btn primary" id="inAdd">Ajouter au plat</button></div>`);
  html = html.replace('data-act="close"', 'data-act="dd-add-ing"').replace('aria-label="Fermer">✕', 'aria-label="Retour aux ingrédients">' + BACK_SVG);
  openModal(html);
  $("#inCat").value = "veg"; $("#inFv").checked = true;
  $("#inCat").onchange = () => { $("#inFv").checked = ["veg", "fruit", "graine"].includes($("#inCat").value); };
  $(nm ? "#inK" : "#inName").focus();
  $("#inAdd").onclick = () => {
    const name = $("#inName").value.trim(); if (!name) return $("#inName").focus();
    if ($("#inK").value === "") return $("#inK").focus();
    const v = { kcal: Math.max(0, num($("#inK").value)), p: Math.max(0, num($("#inP").value)), g: Math.max(0, num($("#inG").value)), l: Math.max(0, num($("#inL").value)), fv: $("#inFv").checked ? 1.1 : 0 };
    const q = Math.max(0, r0(num($("#inQ").value, 100)));
    const bid = "b" + uid();
    S.base[bid] = { name: name.slice(0, 120), portion: "100 g", grams: 100, cat: $("#inCat").value, kcal: r0(v.kcal), p: r1(v.p), g: r1(v.g), l: r1(v.l), fv: v.fv, custom: true };
    DD.ings.push({ name: name.slice(0, 80), unit: "g", amount: q, src: bid, units: [], b: { kcal: v.kcal / 100, p: v.p / 100, g: v.g / 100, l: v.l / 100, fv: v.fv / 100 } });
    save(); ingAdded();
  };
}
function ingSources() {
  // home dishes, and products saved among "Mes plats" (scanned, with a barcode): those count as scanned products
  const dishes = Object.entries(S.foods).filter(([id]) => id !== DD?.id).map(([id, f]) => ({ ...f, id: "mes:" + id, cat: f.ean ? "epi" : "plats" }));
  const base = baseFoods(), names = new Set(base.map(f => norm(f.name)));
  return [...base, ...dishes.filter(f => !names.has(norm(f.name)))];
}
// quantity step of a picker: the search bar and categories go away, the "Ajouter" button sticks above the keyboard
const qtyStep = (el, on) => el?.closest(".sheet")?.classList.toggle("qty-step", on);
// one ingredient of the dish: the same quantity screen as everywhere, then back to the dish
let IE = null;
function openIngEdit(i) {
  const it = DD?.ings[i]; if (!it) return;
  IE = { i, Q: ingQ(it), unitNew: false };
  openModal(sheet(DD.name || "Ingrédient", `<div id="ieBody"></div>`).replace('data-act="close"', 'data-act="ie-back"').replace('aria-label="Fermer">✕', 'aria-label="Retour au plat">' + BACK_SVG), () => { IE = null; });
  renderIngEdit();
}
function renderIngEdit() {
  const el = $("#ieBody"), it = IE && DD?.ings[IE.i]; if (!el || !it) return;
  const Q = IE.Q; Q.render = renderIngEdit;
  el.innerHTML = `<div class="iq">
    <span class="iq-h">${foodAva(kindOf({ name: it.name }))}<span class="iq-t"><b class="iq-n">${esc(it.name)}</b><span class="muted small">${it.unit === "g" ? (it.ml ? `${r0(it.b.kcal * 100 * (it.dens || 1))} kcal / 100 ml` : `${r0(it.b.kcal * 100)} kcal / 100 g`) : esc(it.portion)}</span></span></span>
    ${qtyHtml("ie", Q)}
    ${Q.x ? "" : IE.unitNew ? `<div class="unit-new"><span>1</span><input type="text" id="ieUN" placeholder="tranche, pièce…" aria-label="Nom de l'unité"><span>=</span><input type="number" id="ieUG" inputmode="decimal" min="0" step="1" placeholder="10" aria-label="Poids en grammes"><span>g</span>
      <button class="btn primary sm" data-act="ie-unit-ok">OK</button><button class="btn ghost sm" data-act="ie-unit">Annuler</button></div>` : `<button class="linkbtn" data-act="ie-unit">＋ Autre unité (tranche, pièce…)</button>`}
    <button class="btn primary big" data-act="ie-save">OK · <span class="num" id="ieK"></span> kcal</button>
    <button class="linkbtn danger" data-act="ie-del">${TRASH_SVG} Retirer du plat</button></div>`;
  qtyWire("ie", () => { $("#ieK").textContent = r0(qVals(Q).kcal); });
  if (IE.unitNew) $("#ieUN")?.focus();
}
function saveIngEdit() {
  const it = IE && DD?.ings[IE.i], Q = IE?.Q; if (!it || !(Q.amt > 0)) return;
  it.amount = Q.amt;
  if (!Q.x) { it.u = Q.u.k === "u" ? { n: Q.u.n, g: Q.u.g } : null; it.ml = Q.u.k === "ml"; if (it.ml) it.dens = Q.u.g; }
  IE = null; dishAutoSave(); showDish();
}
function ingQ(it) {
  if (it.unit !== "g") return { x: true, amt: num(it.amount, 1), u: xUnit({ portion: it.portion, name: it.name }), units: [], per: it.b, noPack: true };
  const units = [{ k: "g", n: "g", g: 1 }, ...(it.ml || LIQUID.test(it.name) || DRINKY.test(it.name) ? [{ k: "ml", n: "ml", g: it.dens || density(it.name) }] : []), ...(it.units || []).map(u => ({ k: "u", n: u.n, g: u.g }))];
  if (it.u && !units.some(u => u.k === "u" && u.n === it.u.n)) units.push({ k: "u", n: it.u.n, g: it.u.g });
  const u = it.u ? units.find(x => x.k === "u" && x.n === it.u.n) : it.ml ? units[1] : units[0];
  return { x: false, ml: !!it.ml, amt: num(it.amount), u, units, per: it.b, noPack: true };
}
/* ---------- barcode / label scan ---------- */
// the camera must never stay on once its screen is gone: Android then shows a lasting "Nabooru" notification
let scanner = null, scanGen = 0, scanMeal = null;
function stopScanner() { scanGen++; if (scanner) { scanner.stop(); scanner = null; } }
function startCam(meal) {
  const v = $("#camVideo"); if (!v) return;
  const gen = ++scanGen; scanMeal = meal;
  startScanner(v, code => { navigator.vibrate?.(60); $("#eanInput").value = code; handleCode(code, meal); })
    .then(sc => {
      // the screen was closed (or the app hidden) while the camera was starting: switch it off at once
      if (gen !== scanGen || !v.isConnected || document.hidden) { sc.stop(); return; }
      scanner = sc;
      const b = $("#torchBtn");
      if (sc.torch && b) { let on = false; b.hidden = false; b.onclick = () => { on = !on; sc.setTorch(on); b.setAttribute("aria-pressed", String(on)); }; }
    })
    .catch(() => { const c = $(".cam"); if (c && gen === scanGen) c.outerHTML = `<p class="note">Caméra inaccessible. Autorise la caméra pour cette app dans Chrome, ou tape le numéro sous le code-barre.</p>`; });
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopScanner();
  else if ($("#camVideo") && !scanner && !$(".cam")?.hidden) startCam(scanMeal);
});
function openScan(meal) {
  const live = canScanLive();
  const forIng = meal === "ing", forPn = meal === "pn", forBase = meal === "base";
  let html = sheet("Code-barres · " + (forIng ? "ingrédient" : forPn ? "garde-manger" : forBase ? "aliment de base" : mealLabel(meal)), `
    ${live ? `<div class="cam"><video id="camVideo" muted playsinline></video><div class="aim"></div><div class="hint" id="camHint">Vise le code-barre</div><button class="icobtn torch" id="torchBtn" hidden aria-label="Lampe" title="Lampe" aria-pressed="false">${TORCH_SVG}</button></div>` : `<p class="note">Le scan en direct n'est pas disponible sur ce navigateur. Tape le numéro sous le code-barre.</p>`}
    <div class="row" id="eanRow"><input type="text" id="eanInput" inputmode="numeric" placeholder="Ou tape le numéro : 3017620422003" style="flex:3 1 200px"><button class="btn soft" id="eanGo" style="flex:0 0 auto">Chercher</button></div>
    <div id="scanOut" class="est"></div>
    <div class="label-cta" id="labelCta"><button class="btn primary" data-act="label-photo" data-meal="${meal}">✨ Lire l'étiquette avec Claude</button>${helpQ("label")}</div>`);
  if (forIng) html = html.replace('data-act="close"', 'data-act="dd-add-ing"').replace('aria-label="Fermer">✕', 'aria-label="Retour aux ingrédients">' + BACK_SVG);
  if (!forIng) html = html.replace('data-act="close"', `data-act="add-back" data-meal="${meal}"`).replace('aria-label="Fermer">✕', 'aria-label="Retour">' + BACK_SVG);
  openModal(html, stopScanner);
  $("#eanGo").onclick = () => handleCode($("#eanInput").value, meal);
  if (live) startCam(meal);
}
async function handleCode(code, meal) {
  const clean = String(code).replace(/\D/g, ""), out = $("#scanOut");
  if (clean.length < 8) { out.innerHTML = `<p class="note">Numéro trop court : il en faut 8 ou 13 chiffres.</p>`; return; }
  stopScanner(); const cam = $(".cam"); if (cam) cam.hidden = true;
  const known = baseFoods(true).find(f => f.ean === clean);
  if (known) { const gr = num(known.grams, 100) || 100, k = 100 / gr; renderProduct({ fv: num(known.fv) * k, juice: known.juice, kcal: known.kcal * k, p: known.p * k, g: known.g * k, l: known.l * k, name: known.name, ean: clean, portion: gr, source: "mine", baseId: known.id, cat: known.cat, pack: known.pack || 0, serving: unitsOf(known)[0] || null }, meal); return; }
  out.innerHTML = `<p class="muted small"><span class="spin" aria-hidden="true"></span> Recherche dans Open Food Facts…</p>`;
  // Open Food Facts is sometimes slow: after a few seconds, offer the label photo instead of waiting
  const slow = setTimeout(() => { if ($("#scanOut") === out && out.querySelector(".spin")) out.innerHTML = `<p class="muted small"><span class="spin" aria-hidden="true"></span> Open Food Facts est lent aujourd'hui, j'essaie un autre serveur…</p>`; }, 4000);
  try {
    const p = await lookupBarcode(clean).finally(() => clearTimeout(slow));
    if ($("#scanOut") !== out) return;
    if (!p) { out.innerHTML = `<p class="note">Produit ${esc(clean)} absent d'Open Food Facts. Photographie l'étiquette pour que Claude la lise.</p>`; return; }
    renderProduct(p, meal);
  } catch (e) { out.innerHTML = `<p class="note">Open Food Facts ne répond pas (connexion ?). Réessaie, ou photographie l'étiquette.</p>`; }
}
function openLabelPhoto(meal) {
  stopScanner();
  const out = $("#scanOut") ;
  const host = out || null;
  const pick = document.createElement("input");
  pick.type = "file"; pick.accept = "image/*"; pick.capture = "environment"; pick.multiple = true;
  pick.onchange = async () => {
    const files = [...pick.files]; if (!files.length) return;
    if (!host) return;
    host.innerHTML = `<p class="muted small">Claude lit l'étiquette…</p>`;
    try {
      const r = await (await AI()).readLabel(S.settings.apiKey, { files });
      renderProduct({ name: r.name, kcal: r.kcal, p: r.p, g: r.g, l: r.l, portion: Math.max(1, r0(r.portion_g || 100)), source: r.source, note: r.note, ean: $("#eanInput")?.value.replace(/\D/g, "") || "" }, meal);
    } catch (e) { host.innerHTML = `<p class="note">${esc(await aiMessage(e))}</p>`; }
  };
  pick.click();
}
// a scanned product → garde-manger (name + place; optionally kept in the base foods with its values)
function renderPnProduct(s) {
  const out = $("#scanOut"); if (!out) return;
  const hasV = num(s.kcal) > 0 || num(s.p) > 0, badge = { off: "Trouvé dans Open Food Facts", etiquette: "Lu sur l'étiquette par Claude", estimation: "Valeurs estimées", mine: "Déjà dans tes aliments de base" }[s.source] || "";
  out.innerHTML = `${badge ? `<span class="pill ok" style="justify-self:start">${badge}</span>` : ""}
    <div class="field"><label for="scName">Nom dans ton garde-manger</label><input type="text" id="scName" value="${esc(s.name || "")}"></div>
    <div class="field"><label for="scPnQ">Quantité</label><span class="stepper"><button type="button" data-step="scPnQ" data-d="-1" aria-label="Un de moins">−</button><input type="number" id="scPnQ" min="1" max="99" step="1" inputmode="numeric" value="1"><button type="button" data-step="scPnQ" data-d="1" aria-label="Un de plus">+</button></span></div>
    <div class="field"><label for="scPnTag">Rangement</label><select id="scPnTag">${PN_TAGS.map(([t, i, l]) => `<option value="${t}" ${pnGuess(s.name || "") === t ? "selected" : ""}>${i} ${esc(l)}</option>`).join("")}</select></div>
    ${hasV && s.source !== "mine" ? `<label class="row small" style="gap:8px;flex-wrap:nowrap"><input type="checkbox" id="scKeep" checked style="flex:0 0 auto;width:20px;height:20px"> <span>Garder aussi dans mes aliments de base (${r0(s.kcal)} kcal · ${fr(r1(s.p))} g protéines pour 100 g)</span></label>` : ""}
    <div class="actions"><button class="btn primary" id="scAdd">Ajouter au garde-manger</button></div>`;
  $("#scAdd").onclick = () => {
    const name = $("#scName").value.trim(); if (!name) return $("#scName").focus();
    if ($("#scKeep")?.checked) S.base["b" + uid()] = { name: name.slice(0, 120), portion: "100 g", grams: 100, cat: s.cat || "epi", kcal: r0(s.kcal), p: r1(s.p), g: r1(s.g), l: r1(s.l), fv: offFv(s, 100), ...(s.juice ? { juice: true } : {}), ean: s.ean || "", custom: true };
    const qn = Math.max(1, r0(num($("#scPnQ").value, 1))), ex = pantry().find(x => norm(x.n) === norm(name));
    if (ex) { ex.q = pnQ(ex) + qn; delete ex.low; }
    const n = ex ? 1 : pnPut([name], $("#scPnTag").value, qn);
    save(); renderPantry(); openAdd("pn", addState.to === "pn"); bumpAdd();
    toast(n ? `${name} : ajouté au garde-manger` : `${name} est déjà dans ton garde-manger`);
  };
}
function renderProduct(s, meal) {
  if (meal === "pn") return renderPnProduct(s);
  const out = $("#scanOut"); if (!out) return;
  const er = $("#eanRow"), lc0 = $("#labelCta"); if (er) er.hidden = true; if (lc0) lc0.hidden = !s.empty;
  const liq = !!(s.prepared || s.liquid || LIQUID.test(s.name || "") || DRINKY.test(s.name || "")), U = liq ? "ml" : "g";
  const badge = { off: ["ok", "Trouvé dans Open Food Facts"], etiquette: ["ok", "Lu sur l'étiquette par Claude"], estimation: ["warn", "Valeurs estimées, tableau non lu"], mine: ["ok", "Déjà dans tes aliments de base"] }[s.source] || ["", ""];
  out.innerHTML = `
    <span class="pill ${badge[0]}" style="justify-self:start">${badge[1]}</span>
    ${s.empty ? `<p class="note warn-note">Open Food Facts connaît ce produit mais <b>n'a pas ses valeurs nutritionnelles</b> : lis l'étiquette avec Claude, ou recopie-les ci-dessous.</p>`
      : s.prepared ? `<p class="note">Valeurs <b>une fois préparé</b> (bouillon dilué dans l'eau, soupe…), pour 100 ml. Indique la quantité de liquide préparé, pas le poids du cube ou de la poudre.</p>`
      : s.source === "off" && !s.complete ? `<p class="note">Valeurs incomplètes dans la base : vérifie avec le paquet.</p>` : ""}
    <div class="field"><label for="scName">Produit</label><input type="text" id="scName" value="${esc(s.name)}"></div>
    <span class="label">${s.prepared ? "Pour 100 ml préparé" : liq ? "Pour 100 ml" : "Pour 100 g"}</span>
    <div class="form-grid">
      <div class="field"><label for="scK">kcal</label><input type="number" id="scK" inputmode="numeric" value="${r0(s.kcal)}"></div>
      <div class="field"><label for="scP">Protéines (g)</label><input type="number" id="scP" step="0.1" inputmode="decimal" value="${r1(s.p)}"></div>
      <div class="field"><label for="scG">Glucides (g)</label><input type="number" id="scG" step="0.1" inputmode="decimal" value="${r1(s.g)}"></div>
      <div class="field"><label for="scL">Lipides (g)</label><input type="number" id="scL" step="0.1" inputmode="decimal" value="${r1(s.l)}"></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="scQ">${meal === "ing" ? "Quantité dans la recette" : meal === "base" ? "Portion habituelle" : "Quantité mangée"} (${U})</label><input type="number" id="scQ" step="5" inputmode="numeric" value="${r0(s.portion)}"></div>
      <div class="field"><label for="scPack">Paquet entier (${U})</label><input type="number" id="scPack" step="5" inputmode="numeric" placeholder="facultatif" value="${s.pack || ""}"></div>
    </div>
    ${s.serving ? `<div class="ms-fr"><span class="muted small">Par ${esc(s.serving.n)}</span><div class="chips" id="scSv">${[1, 2, 3].map(n => `<button type="button" class="chip sm" data-v="${r0(n * s.serving.g)}">${n} ${esc(n > 1 ? plural(s.serving.n) : s.serving.n)} (${r0(n * s.serving.g)} ${U})</button>`).join("")}</div></div>` : ""}
    ${liq ? `<div class="ms-fr"><span class="muted small">Raccourcis</span><div class="chips" id="scGl">${[[150, "petit verre"], [200, "verre"], [250, "grand verre"], [300, "bol"]].map(([v, l]) => `<button type="button" class="chip sm" data-v="${v}">${l} ${v} ml</button>`).join("")}</div></div>` : ""}
    <div class="ms-fr" id="scFr"><span class="muted small">Part du paquet</span><div class="chips">${FRACS.map(([f, l]) => `<button type="button" class="chip sm" data-f="${f}">${l}</button>`).join("")}</div></div>
    <div id="scTot" class="est-item" style="grid-template-columns:1fr auto"></div>
    ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}
    <label class="row small" style="gap:8px;flex-wrap:nowrap" ${meal === "base" ? "hidden" : ""}><input type="checkbox" id="scKeep" ${s.source === "mine" && meal !== "base" ? "" : "checked"} style="flex:0 0 auto;width:20px;height:20px"> <span>${s.source === "mine" ? "Mettre à jour dans mes aliments de base" : "Garder dans mes aliments de base"}</span></label>
    <div class="field" id="scCatF"><label for="scCat">Catégorie</label><select id="scCat">${CATS.filter(([c]) => !["recent", "mes", "plat"].includes(c)).map(([c, l]) => `<option value="${c}" ${(s.cat || "epi") === c ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="actions"><button class="btn primary big" id="scAdd">${meal === "ing" ? "Ajouter au plat" : meal === "base" ? (s.source === "mine" ? "Mettre à jour l'aliment" : "Ajouter à mes aliments") : "Ajouter au " + esc(mealLabel(meal).toLowerCase())}</button></div>`;
  const calc = () => {
    const q = num($("#scQ").value, 0) / 100;
    const v = { kcal: num($("#scK").value) * q, p: num($("#scP").value) * q, g: num($("#scG").value) * q, l: num($("#scL").value) * q, fv: offFv(s, q * 100) };
    $("#scTot").innerHTML = `<span><b>${r0(v.kcal)} kcal</b> pour ${r0(q * 100)} ${U}${fvCount(v) ? ` · 🥦 ${fr(fvCount(v))}` : ""} ${macroStack(v.p, v.g, v.l)}</span><span class="num small" style="text-align:right"><span style="color:var(--prot)">P ${r1(v.p)}</span> · <span style="color:var(--carb)">G ${r1(v.g)}</span> · <span style="color:var(--fat)">L ${r1(v.l)}</span></span>`;
    return v;
  };
  ["#scK", "#scP", "#scG", "#scL", "#scQ"].forEach(id => $(id).addEventListener("input", calc));
  const frac = () => { const pk = num($("#scPack").value), q = num($("#scQ").value); $("#scFr").hidden = !(pk > 0); $$("#scFr [data-f]").forEach(c => c.setAttribute("aria-pressed", String(pk > 0 && Math.abs(q / pk - num(c.dataset.f)) < 0.01))); };
  $("#scPack").addEventListener("input", frac); $("#scQ").addEventListener("input", frac);
  $$("#scFr [data-f]").forEach(c => c.onclick = () => { $("#scQ").value = r0(num($("#scPack").value) * num(c.dataset.f)); calc(); frac(); });
  const svOn = () => $$("#scSv [data-v]").forEach(c => c.setAttribute("aria-pressed", String(num(c.dataset.v) === num($("#scQ").value))));
  $$("#scGl [data-v], #scSv [data-v]").forEach(c => c.onclick = () => { $("#scQ").value = c.dataset.v; calc(); frac(); svOn(); });
  $("#scQ").addEventListener("input", svOn); svOn();
  calc(); frac();
  $("#scKeep").onchange = () => { $("#scCatF").hidden = !$("#scKeep").checked; }; $("#scCatF").hidden = !$("#scKeep").checked;
  $("#scAdd").onclick = () => {
    const v = calc(), grams = r0(num($("#scQ").value, 0)); if (!grams) { $("#scQ").focus(); return; }
    const name = $("#scName").value.trim() || "Produit";
    let keptId = null;
    if ($("#scKeep").checked) {
      const nid = keptId = s.baseId || "b" + uid(), old = S.base[nid] || {}, isOrig = FOODS.some(f => f.id === nid);
      const pg = meal === "ing" ? (old.grams || r0(s.portion) || 100) : grams, kk = pg / grams;
      S.base[nid] = { ...old, name: name.slice(0, 120), portion: pg + (s.prepared ? " ml (préparé)" : liq ? " ml" : " g"), grams: pg, pack: r0(num($("#scPack").value)) || old.pack || 0, cat: $("#scCat").value, kcal: r0(v.kcal * kk), p: r1(v.p * kk), g: r1(v.g * kk), l: r1(v.l * kk), fv: offFv(s, pg) || old.fv || 0, ...(s.juice ? { juice: true } : {}), ean: s.ean || old.ean || "", ...(isOrig ? {} : { custom: true }),
        ...(s.serving && !(old.units || []).some(u => u.n === s.serving.n) ? { units: [...(old.units || []), s.serving] } : {}) };
      save();
    }
    if (meal === "base") { renderAll(); openAdd("base", addState.to === "base"); bumpAdd(); return toast(`${name} : dans tes aliments de base`); }
    if (meal === "ing" && DD) {
      DD.ings.push({ name: name.slice(0, 80), unit: "g", amount: grams, ...(liq ? { ml: true, dens: s.prepared ? 1 : density(name) } : {}),...(keptId ? { src: keptId } : {}), units: keptId ? S.base[keptId]?.units || [] : [], b: { kcal: num($("#scK").value) / 100, p: num($("#scP").value) / 100, g: num($("#scG").value) / 100, l: num($("#scL").value) / 100, fv: offFv(s, 100) / 100 } });
      if (addState.to === "ing") { openAdd("ing", true); bumpAdd(); return toast(name + " ajouté au plat"); }
      return ingAdded();
    }
    const svN = s.serving && Math.abs(grams / s.serving.g - Math.round(grams / s.serving.g)) < 0.01 ? Math.round(grams / s.serving.g) : 0;
    addEntry(meal, { name, portion: svN ? `${svN} ${svN > 1 ? plural(s.serving.n) : s.serving.n} (${grams} ${U})` : grams + (liq ? " ml" : " g"), grams, ml: liq, pack: num($("#scPack").value), ...v });
    openAdd(meal, true); bumpAdd(); toast(name + " ajouté");
  };
}

/* ---------- timer ---------- */
let T = null, audio = null;
// the audio context only runs while a beep sounds: a context left running makes Android show a "media playing" notification
let audioIdle = 0;
function beep(freq = 880, dur = 0.15) { try { if (!audio) return; clearTimeout(audioIdle); audio.resume?.(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = freq; g.gain.value = 0.15; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur); audioIdle = setTimeout(() => audio?.suspend?.(), dur * 1000 + 300); } catch (e) {} }
function closeAudio() { clearTimeout(audioIdle); try { audio?.close?.(); } catch (e) {} audio = null; }
function stopTimerResources() { if (T) { clearInterval(T.iv); try { T.lock?.release(); } catch (e) {} T = null; } setTimeout(() => { if (!T) closeAudio(); }, 600); }
async function startTimer(sid) {
  const s = SESSIONS.find(x => x.id === sid); if (!s) return;
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  let lock = null; try { lock = await navigator.wakeLock?.request("screen"); } catch (e) {}
  openModal(sheet(s.name, `<div class="timer" id="timerBody"></div>`), stopTimerResources);
  T = { s, i: 0, end: Date.now() + s.steps[0][1] * 1000, paused: 0, lock, iv: null };
  beep(660); T.iv = setInterval(tick, 200); tick();
}
function tick() {
  const b = $("#timerBody"); if (!T || !b || T.done) return;
  const now = Date.now(); let rem = T.paused ? T.paused : T.end - now;
  if (!T.paused && rem <= 0) {
    T.i++;
    if (T.i >= T.s.steps.length) { T.done = true; clearInterval(T.iv); beep(990, 0.4); navigator.vibrate?.([200, 100, 200]); finishTimer(); return; }
    T.end = now + T.s.steps[T.i][1] * 1000; rem = T.s.steps[T.i][1] * 1000; beep(isRest(T.s.steps[T.i][0]) ? 520 : 880); navigator.vibrate?.(120);
  }
  const st = T.s.steps[T.i], nx = T.s.steps[T.i + 1], sec = Math.ceil(rem / 1000), mm = Math.floor(sec / 60), ss = sec % 60;
  const done = T.s.steps.slice(0, T.i).reduce((a, x) => a + x[1], 0) + (st[1] - rem / 1000);
  // during a rest, the next exercise is already shown so you can get ready
  const pre = isRest(st[0]) && nx && !isRest(nx[0]) ? EX[nx[0]] : null;
  b.innerHTML = `<span class="label">Étape ${T.i + 1} / ${T.s.steps.length}</span>
    <div class="step" style="color:${isRest(st[0]) ? "var(--muted)" : "var(--ink)"}">${esc(EX[st[0]].name)}</div>
    ${exLoad(st[0])}<div class="clock">${mm ? mm + ":" + pad(ss) : ss}</div>
    ${pre ? `<div class="tnext"><span class="label">Ensuite</span><b class="tnext-n">${esc(pre.name)}</b>${exLoad(nx[0])}<p class="how">${esc(pre.how)}</p>${pre.tip ? `<p class="muted small">💡 ${esc(pre.tip)}</p>` : ""}</div>`
      : `<p class="how">${esc(EX[st[0]].how)}</p>${EX[st[0]].tip ? `<p class="muted small">💡 ${esc(EX[st[0]].tip)}</p>` : ""}`}
    <div class="bar"><i style="width:${Math.min(100, done / sessSec(T.s) * 100)}%;background:var(--accent)"></i></div>
    ${pre ? "" : `<div class="muted">${nx ? "Ensuite : " + esc(EX[nx[0]].name) : "Dernière étape !"}</div>`}
    <div class="actions"><button class="btn" data-act="pause">${T.paused ? "Reprendre" : "Pause"}</button><button class="btn" data-act="skip">Passer</button></div>`;
}
function finishTimer() {
  const s = T.s, min = Math.max(1, Math.round(sessSec(s) / 60));
  $("#timerBody").innerHTML = `<span class="label">Terminé</span><div class="step">Bravo, c'est fait !</div><div class="muted num">${min} min · environ ${actKcal(s.met, min)} kcal</div>
    <div class="actions"><button class="btn primary" data-act="save-sess" data-id="${s.id}">Noter dans ma journée</button><button class="btn ghost" data-act="close">Fermer sans noter</button></div>`;
}

/* ---------- Claude cards ---------- */
const SUG = { busy: false, html: "" };
async function suggest() {
  const d = day(), t = totals(d), tg = targets(d);
  const cur = MEALS.findIndex(x => x[0] === defaultMeal());
  const next = MEALS.find(([m], i) => i >= cur && !d.entries.some(e => e.meal === m)) || MEALS[cur];
  SUG.busy = true; SUG.html = ""; renderIdeas();
  try {
    const ideas = await (await AI()).suggestMeals(S.settings.apiKey, { prefs: S.settings.prefs, eaten: d.entries.map(e => e.name).join(", "), kcalLeft: Math.max(0, tg.kcal - r0(t.kcal)), protLeft: Math.max(0, tg.p - r0(t.p)), mealLabel: next[1], dishes: Object.values(S.foods).filter(f => !f.ean).map(f => f.name).slice(0, 30).join(", ") });
    SUG.html = ideas.map(x => `<div class="est-item" style="grid-template-columns:1fr auto"><span><b>${esc(x.titre)}</b><br><span class="muted small">${esc(x.description)}</span></span><span class="num small" style="text-align:right">${r0(x.kcal)} kcal<br><b style="color:var(--prot)">${r1(x.p)} g P</b></span></div>`).join("") || `<p class="note">Pas d'idée reçue. Réessaie.</p>`;
  } catch (e) { SUG.html = `<p class="note">${esc(await aiMessage(e))}</p>`; }
  SUG.busy = false; renderIdeas();
}

/* ---------- backup ---------- */
function backupCounts() {
  return { days: Object.values(S.days).filter(d => d.entries?.length || d.acts?.length).length, dishes: Object.keys(S.foods).length,
    base: Object.values(S.base).filter(o => !o.hidden || Object.keys(o).length > 2).length, measures: Object.keys(S.measures).length };
}
function downloadFile(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportData() {
  const { apiKey, ...settings } = S.settings;
  const data = { app: "coach-recompo", kind: "tout", version: 1, exportedAt: new Date().toISOString(), days: S.days, foods: foodsWithPhotos(), measures: S.measures, base: S.base, settings };
  downloadFile(`coach-recompo-tout-${TODAY()}.json`, JSON.stringify(data, null, 1), "application/json");
  S.lastBackup = TODAY(); save(); renderAll(); toast("Sauvegarde complète téléchargée");
}
function exportDishes() {
  const n = Object.keys(S.foods).length; if (!n) return toast("Aucun plat à exporter.");
  const data = { app: "coach-recompo", kind: "plats", version: 1, exportedAt: new Date().toISOString(), foods: foodsWithPhotos(), base: S.base };
  downloadFile(`coach-recompo-plats-${TODAY()}.json`, JSON.stringify(data, null, 1), "application/json");
  toast(`${n} plat${n > 1 ? "s" : ""} exporté${n > 1 ? "s" : ""}`);
}
// dishes → the Markdown recipe format (public/recettes-modele.md), so they can be edited on a computer and re-imported
function dishesToMd() {
  const typeLabel = { pdj: "petit-déj", repas: "plat", entree: "entrée", dessert: "dessert", gouter: "goûter", autre: "autre" };
  const n1 = x => String(Math.round(x * 10) / 10).replace(".", ",");
  const cell = s => String(s).replace(/\|/g, "/").replace(/\n/g, " ");
  const tip = c => `- ${c.type === "remplacement" ? "Remplacement" : "Ajout"} : ${c.avant ? `${c.avant} → ` : ""}${c.apres}${c.gainP ? ` (+${n1(c.gainP)} g prot.)` : ""}${c.pourquoi ? ` — ${c.pourquoi}` : ""}`;
  const dishes = Object.values(S.foods).filter(f => f.ings?.length).sort((a, b) => a.name.localeCompare(b.name));
  const body = dishes.map(f => {
    const rows = f.ings.map(it => {
      if (it.unit !== "g") {
        // counted by the portion: find its weight in the label ("1 tranche (28 g)", "bol 250 ml"), else write the portion as a 100 g unit
        const m = String(it.portion || "").match(/\(\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\s*\)|(\d+(?:[.,]\d+)?)\s*(g|ml)(?![a-zà-ÿœ])/i);
        const pg = m ? num((m[1] || m[3]).replace(",", ".")) : 0, isMl = m && /ml/i.test(m[2] || m[4]), k = pg > 0 ? 100 / pg : 1;
        const q = pg > 0 ? `${n1(it.amount * pg)} ${isMl ? "ml" : "g"}` : `${n1(it.amount)} portion (${n1(it.amount * 100)} g)`;
        return `| ${cell(it.name)} | ${q} | ${Math.round(it.b.kcal * k)} | ${n1(it.b.p * k)} | ${n1(it.b.g * k)} | ${n1(it.b.l * k)} | ${n1((it.b.fv || 0) * k)} |`;
      }
      const d = it.ml ? it.dens || 1 : 1, q = it.ml ? `${n1(it.amount / d)} ml` : it.u ? `${n1(it.amount / it.u.g)} ${it.u.n} (${n1(it.amount)} g)` : `${n1(it.amount)} g`;
      return `| ${cell(it.name)} | ${q} | ${Math.round(it.b.kcal * 100 * d)} | ${n1(it.b.p * 100 * d)} | ${n1(it.b.g * 100 * d)} | ${n1(it.b.l * 100 * d)} | ${n1((it.b.fv || 0) * 100 * d)} |`;
    });
    return [`## ${f.name}`, `Portions : ${f.serv || 1}`, f.portion ? `Une part : ${f.portion}` : "", typesOf(f).length ? `Type : ${typesOf(f).map(t => typeLabel[t] || dishType(t)?.[1] || t).join(", ")}` : "",
      f.url ? `Lien : ${f.url}` : "", /^https:/.test(f.photo || "") ? `Photo : ${f.photo}` : "",
      f.tips?.length ? `\nAstuces :\n${f.tips.map(tip).join("\n")}` : "",
      `\n| Ingrédient | Quantité | kcal | Prot. | Gluc. | Lip. | Fruits/lég. |\n|---|---|---|---|---|---|---|\n${rows.join("\n")}`].filter(Boolean).join("\n");
  });
  return { n: dishes.length, text: `# Mes recettes Nabooru\n\nExport du ${fmtDate(TODAY())}. Format et consigne pour Claude : https://helene-b17.github.io/coach-recompo/recettes-modele.md\n\n---\n\n${body.join("\n\n")}\n` };
}
function exportMd() {
  const { n, text } = dishesToMd(); if (!n) return toast("Aucun plat avec des ingrédients à exporter.");
  downloadFile(`recettes-recompo-${TODAY()}.md`, text, "text/markdown");
  toast(`${n} recette${n > 1 ? "s" : ""} exportée${n > 1 ? "s" : ""}`);
}
const safePhoto = u => typeof u === "string" && /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'<>]+)$/.test(u) ? u : undefined;
const safeLink = u => typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : undefined;
function cleanFoods(foods) {
  const out = {};
  for (const [id, f] of Object.entries(foods || {})) {
    if (!f || typeof f !== "object" || !f.name) continue;
    out[id] = { ...f, name: String(f.name).slice(0, 120), photo: safePhoto(f.photo), url: safeLink(f.url), ings: Array.isArray(f.ings) ? f.ings.filter(it => it && it.b) : f.ings };
  }
  return out;
}
const cleanSettings = st => ({ ...st, recSites: Array.isArray(st?.recSites) ? st.recSites.filter(x => x && safeLink(x.u)) : undefined });
async function importData(file) {
  const text = await file.text();
  if (/\.(md|markdown|txt)$/i.test(file.name) || /^\s*#/.test(text)) { openImport(); return readImport(text); }
  try {
    const o = JSON.parse(text);
    if (o.app !== "coach-recompo") throw new Error("format");
    if (o.kind === "plats") {
      const n = Object.keys(o.foods || {}).length;
      Object.assign(S.foods, cleanFoods(o.foods)); Object.assign(S.base, o.base || {});
      save(); renderAll(); return toast(`${n} plat${n > 1 ? "s" : ""} restauré${n > 1 ? "s" : ""}`);
    }
    Object.assign(S.days, normDays(o.days)); Object.assign(S.foods, cleanFoods(o.foods)); Object.assign(S.measures, o.measures || {}); Object.assign(S.base, o.base || {});
    const key = S.settings.apiKey;
    S.settings = { ...DEFAULTS, ...S.settings, ...cleanSettings(o.settings || {}), apiKey: key };
    if (S.loadFailed) { S.loadFailed = false; } // a full restore replaces the unreadable data
    save(); fillSettings(); applyTheme(); renderAll(); toast("Données restaurées");
  } catch (e) { toast("Ce fichier n'est pas une sauvegarde Nabooru."); }
}

/* ---------- events ---------- */
document.addEventListener("click", e => { if (e.target.closest("summary .help-q")) e.preventDefault(); }, true);
document.addEventListener("toggle", e => { const d = e.target; if (d.dataset?.fold) FOLD[d.dataset.fold] = d.open; }, true);
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, d = day();
  switch (a) {
    case "overlay": if (e.target === b && !T) { if (DD?.claude && $("#dishEd")) return dishBackToAi(); closeModal(); } return;
    case "close": return DD?.claude && $("#dishEd") ? dishBackToAi() : closeModal();
    case "goto-profil": S.tab = "profil"; renderHeader(); return window.scrollTo(0, 0);
    case "prof-pick": return profPick(b.dataset.k, b.dataset.v);
    case "prof-save": return saveProf();
    case "prof-tab": PTAB = b.dataset.t; return renderProf();
    case "meas-open": return openMeas();
    case "meas-save": return saveMeas();
    case "goto-weigh": { const i = $("#qW"); i?.scrollIntoView({ block: "center" }); return i?.focus(); }
    case "open-add": if (!b.closest("#mealSheet")) openMealId = null; return openAdd(b.dataset.meal);
    case "scan": return openScan(b.dataset.meal);
    case "label-photo": return openLabelPhoto(b.dataset.meal);
    case "cat": addState.cat = b.dataset.cat; addState.q = ""; addState.sel = null; $("#foodSearch").value = ""; return renderFoodList();
    case "pick": {
      const f = findFood(b.dataset.id); if (!f) return;
      if (addState.to === "base" && !String(f.id).startsWith("off:")) return openBase(f.id);
      addState.sel = pickFor(f); return renderPickQty();
    }
    case "pick-back": addState.sel = null; return renderFoodList();
    case "pick-add": {
      const Q = addState.sel, to = addState.to; if (!Q || !(Q.amt > 0)) return;
      if (to === "ing") { if (!DD) return; DD.ings.push(ingFromQ(Q)); }
      else if (to === "base") offToBase(Q.f, Q);
      else if (!addFromQ(addState.meal, Q)) return;
      addState.sel = null; renderFoodList(); bumpAdd();
      return toast(`${Q.f.name} ${to === "ing" ? "ajouté au plat" : to === "base" ? "ajouté à tes aliments" : "ajouté"} · ${amtTxt(Q)}`);
    }
    case "quick-add": {
      const f = findFood(b.dataset.id), to = addState.to; if (!f) return;
      let what = "";
      if (to === "ing") { if (!DD) return; const it = ingFor(f); DD.ings.push(it); what = "ajouté au plat · " + ingLabel(it); }
      else if (to === "base") { offToBase(f); what = "ajouté à tes aliments"; }
      else { const Q = pickState(f); if (!addFromQ(addState.meal, Q)) return; what = "ajouté · " + amtTxt(Q); }
      bumpAdd(); b.classList.add("done"); b.innerHTML = CHECK_SVG; b.disabled = true;
      setTimeout(() => { if (b.isConnected) { b.classList.remove("done"); b.innerHTML = PLUS_SVG; b.disabled = false; } }, 1400);
      return toast(`${f.name} ${what}`);
    }
    case "ex-pick": LIBS.pick = LIBS.pick === b.dataset.k ? null : b.dataset.k; LIBS.open = b.dataset.k; return renderExLib();
    case "ex-log": LIBS.pick = null; LIBS.open = b.dataset.k; return logEx(b.dataset.k, num(b.dataset.min));
    case "add-ccat": addState.ccat = b.dataset.c || null; addState.sel = null; $("#foodList").scrollTop = 0; return renderFoodList();
    case "add-fcat": addState.fcat = b.dataset.c || null; addState.sel = null; $("#foodList").scrollTop = 0; return renderFoodList();
    case "add-ckind": Object.assign(addState, { ckind: b.dataset.c || null, ccat: null, fcat: null, sel: null }); $("#foodList").scrollTop = 0; return renderFoodList();
    case "fcat-open": BS.cat = b.dataset.c; BS.q = ""; $("#baseSearch").value = ""; renderBase(); return window.scrollTo(0, 0);
    case "fcat-back": BS.cat = null; return renderBase();
    case "fcat-new": return openCatEd(null, true);
    case "fcat-edit": return openCatEd(b.dataset.c, true);
    case "fcat-fill": return openFCatFill(b.dataset.c);
    case "fcat-save": {
      const c = b.dataset.c, name = $("#catName").value.trim().slice(0, 30), emoji = firstGlyph($("#catEmo").value) || "🏷️";
      if (!name) { $("#catName").focus(); return toast("Donne un nom à la catégorie"); }
      if (!c) { const id = "fc" + uid(); (S.settings.fcats ||= []).push({ id, name, emoji }); save(); BS.cat = id; BS.q = ""; $("#baseSearch").value = ""; renderBase(); return openFCatFill(id); }
      if (isMyFCat(c)) Object.assign(S.settings.fcats.find(x => x.id === c), { name, emoji }); else (S.settings.fcatEdit ||= {})[c] = { name, emoji };
      save(); closeModal(); return renderBase();
    }
    case "fcat-del": {
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.classList.add("confirm"); b.innerHTML = TRASH_SVG + " Supprimer ? (les aliments restent)"; return; }
      const c = b.dataset.c; S.settings.fcats = (S.settings.fcats || []).filter(x => x.id !== c);
      for (const [id, l] of Object.entries(S.settings.ftags || {})) S.settings.ftags[id] = l.filter(t => t !== c);
      if (BS.cat === c) BS.cat = null; save(); closeModal(); return renderBase();
    }
    case "dcat-open": DS.cat = b.dataset.c; DS.q = ""; $("#dishSearch").value = ""; return renderDishes();
    case "dcat-back": DS.cat = null; return renderDishes();
    case "dcat-new": return openCatEd(null);
    case "dcat-edit": return openCatEd(b.dataset.c);
    case "dcat-fill": return openCatFill(b.dataset.c);
    case "cat-save": {
      const c = b.dataset.c, name = $("#catName").value.trim().slice(0, 30), emoji = firstGlyph($("#catEmo").value) || "🏷️";
      if (!name) { $("#catName").focus(); return toast("Donne un nom à la catégorie"); }
      if (!c) { const id = "c" + uid(); (S.settings.cats ||= []).push({ id, name, emoji }); save(); DS.cat = id; DS.q = ""; $("#dishSearch").value = ""; renderDishes(); return openCatFill(id); }
      if (isMyCat(c)) Object.assign(S.settings.cats.find(x => x.id === c), { name, emoji }); else (S.settings.catEdit ||= {})[c] = { name, emoji };
      save(); closeModal(); return renderDishes();
    }
    case "cat-del": {
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.classList.add("confirm"); b.innerHTML = TRASH_SVG + " Supprimer ? (les plats restent)"; return; }
      const c = b.dataset.c; S.settings.cats = (S.settings.cats || []).filter(x => x.id !== c);
      for (const f of Object.values(S.foods)) if (Array.isArray(f.types)) f.types = f.types.filter(t => t !== c);
      if (DS.cat === c) DS.cat = null; save(); closeModal(); return renderDishes();
    }
    case "add-mode": {
      const m = b.dataset.m, to = addState.to;
      if (m === "scan") return openScan(to === "meal" ? addState.meal : to);
      addState.mode = m; addState.sel = null; if (m === "cats") Object.assign(addState, { ckind: null, ccat: null, fcat: null }); renderFoodList();
      if (m === "photo" && to === "pn") { if (!addState.ai?.files?.length) $("#aiPhoto")?.click(); }
      else if (m === "photo") to === "meal" ? (!addState.ai?.file && $("#aiPhotoCam")?.click()) : (openScan(to), openLabelPhoto(to));
      else if (m === "ai") $("#aiText")?.focus(); else if (m === "search") $("#foodSearch")?.focus();
      return;
    }
    case "add-label": { const to = addState.to; openScan(to); return openLabelPhoto(to); }
    case "base-new-typed": { const n = addState.q.trim(); return openBase(null, n ? { name: n.charAt(0).toUpperCase() + n.slice(1) } : null); }
    case "add-ai-go": return addAiGo();
    case "add-ai-del": addState.ai.items.splice(num(b.dataset.i), 1); return renderAddAi();
    case "add-ai-nophoto": { const C = addState.ai; if (C) { C.file = null; C.files = []; } return renderAddAi(); }
    case "add-ai-phmenu": { const C = addState.ai; if (C) C.phMenu = !C.phMenu; return renderAddAi(); }
    case "add-ai-dish": return openAiDish(num(b.dataset.i));
    case "add-ai-ddel": addState.ai.dishes.splice(num(b.dataset.i), 1); return renderAddAi();
    case "dd-claude-ok": return claudeDishOk();
    case "add-ai-add": { const A = addState.ai; const n = (A?.items.length || 0) + (A?.dishes?.length || 0); if (!n) return; (A.dishes || []).forEach(d => addAiDish(addState.meal, d)); A.items.forEach(x => addEntry(addState.meal, x)); addState.ai = null; toast("Ajouté au " + mealLabel(addState.meal).toLowerCase()); return addDone(); }
    case "add-ai-cancel": addState.ai = null; return addDone();
    case "add-done": return addDone();
    case "add-back": return openAdd(b.dataset.meal, b.dataset.meal === addState.meal || b.dataset.meal === addState.to);
    case "qx-step": case "qx-set": case "qx-unit": case "qx-pack": case "qx-pack-ok": return qAct(a, b);
    case "new-dish-from-add": return openDish(null, addState.q.trim());
    case "ms-def": toggleDef(b.dataset.id); MS.sel = null; return renderMealSheet();
    case "food-fav": { const n = lc(b.dataset.n), cur = favFoods(); S.settings.favFoods = cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n]; save();
      renderDishes(); renderBase(); if ($("#foodList")) addState.sel ? renderPickQty() : renderFoodList(); if ($("#eeBody")) renderEntryEdit(); if ($("#dmBody")) renderDishToMeal();
      return toast(isFavF(n) ? `${b.dataset.n} : ajouté à tes favoris ⭐` : `${b.dataset.n} : retiré des favoris`); }
    case "quick": { const f = S.foods[b.dataset.id]; if (f) { addEntry(b.dataset.meal, f); toast(f.name + " ajouté"); } return; }
    case "idea": { const x = ideaAll().find(y => y.id === b.dataset.id); if (x) { addEntry(b.dataset.meal, { name: x.n, portion: x.q, kcal: x.kcal, p: x.p, g: x.g, l: x.l, fv: x.fv || 0 }); toast(x.n + " ajouté au " + mealLabel(b.dataset.meal).toLowerCase()); } return; }
    case "suggest": return suggest();
    case "idea-meal": IDX.meal = b.dataset.m; IDX.spin = 0; return renderIdeas();
    case "idea-spin": IDX.spin++; return renderIdeas();
    case "idea-hide": {
      const id = b.dataset.id, mineL = S.settings.ideasMine || [];
      if (mineL.some(x => x.id === id)) { S.settings.ideasMine = mineL.filter(x => x.id !== id); IDX.msg = "Ton idée est supprimée."; }
      else { S.settings.ideasHide = [...new Set([...(S.settings.ideasHide || []), id])]; IDX.msg = ""; }
      save(); return renderIdeas();
    }
    case "idea-unhide": S.settings.ideasHide = []; IDX.msg = ""; save(); return renderIdeas();
    case "idea-form": IDX.form = !IDX.form; IDX.msg = ""; renderIdeas(); if (IDX.form) $("#idN")?.focus(); return;
    case "idea-fm": b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true"); return;
    case "idea-save": {
      const n = $("#idN").value.trim(), p = num($("#idP").value), k = num($("#idK").value);
      const m = $$(".idea-form [data-act=idea-fm][aria-pressed=true]").map(x => x.dataset.k).join("");
      if (!n || !(p > 0) || !(k > 0)) return toast("Il faut au moins un nom, les protéines et les calories.");
      if (!m) return toast("Choisis au moins un moment.");
      S.settings.ideasMine = [{ id: "u" + uid(), n: n.slice(0, 80), q: $("#idQ").value.trim().slice(0, 80) || "1 portion", tip: $("#idT").value.trim().slice(0, 120), kcal: r0(k), p: r1(p), g: r1(num($("#idG").value)), l: r1(num($("#idL").value)), fv: r1(num($("#idN").dataset.fv)), m }, ...(S.settings.ideasMine || [])].slice(0, 200);
      IDX.form = false; IDX.msg = "Idée ajoutée : elle sera proposée quand elle colle à ce qu'il te manque."; save(); return renderIdeas();
    }
    case "copy-y": { const y = S.days[addDays(S.date, -1)]; y.entries.filter(x => x.meal === b.dataset.meal).forEach(x => { addEntry(x.meal, { ...x, grams: x.g0 || 0 }, x.qty); if (x.unitSet) { const en = ensureDay().entries.at(-1); en.unitSet = true; en.ml = !!x.ml; } }); saveDay(); return toast("Repas d'hier recopié"); }
    case "open-meal": return openMeal(b.dataset.meal);
    case "meal-copy": return copyMeal(b.dataset.meal);
    case "meal-share": return shareMeal(b.dataset.meal);
    case "meal-paste": return pasteMeal(b.dataset.meal);
    case "imp-meal": return improveCurrentMeal();
    case "imp-close": IMP = {}; return renderMealSheet();
    case "imp-apply": {
      const dd = ensureDay(), m = IMP.meal; if (!IMP.data) return;
      // foods left as they were keep their entry (amount, package…); variants and additions are new entries
      const its = impItems(), keep = new Set(its.map(x => x.src).filter(Boolean));
      dd.entries = dd.entries.filter(e => e.meal !== m || keep.has(e.id));
      for (const x of its) if (!x.src) dd.entries.push({ id: uid(), meal: m, name: String(x.name).slice(0, 120), portion: String(x.portion).slice(0, 120), qty: 1, kcal: r0(x.kcal), p: r1(x.p), g: r1(x.g), l: r1(x.l), fv: Math.max(0, r1(x.fv || 0)) });
      IMP = {}; saveDay(); renderAll(); return toast("Repas amélioré");
    }
    case "imp-save": {
      const r = IMP.data; if (!r) return;
      r.items = impItems();
      const t = r.items.reduce((a, x) => ({ kcal: a.kcal + x.kcal, p: a.p + x.p, g: a.g + x.g, l: a.l + x.l, fv: a.fv + (x.fv || 0) }), { kcal: 0, p: 0, g: 0, l: 0, fv: 0 });
      S.foods["d" + uid()] = dishRecord({ name: String(r.titre), portion: "1 repas", serv: 1, manual: {}, recipe: "", ings: r.items.map(x => ({ name: String(x.name).slice(0, 80), unit: "x", amount: 1, portion: String(x.portion).slice(0, 60), b: { kcal: x.kcal, p: x.p, g: x.g, l: x.l, fv: x.fv || 0 } })) });
      save(); renderAll(); return toast("Enregistré dans Mes plats");
    }
    case "del-entry": { const dd = ensureDay(); dd.entries = dd.entries.filter(x => x.id !== b.dataset.id); saveDay(); return renderAll(); }
    case "fv-ideas": fvIdeas = !fvIdeas; return renderFv();
    case "fv-minus": { const dd = ensureDay(); dd.fvAdj = r1(Math.max(0, (dd.fvAdj || 0) - 1)); saveDay(); renderFv(); renderWeek(); return toast("Une portion retirée"); }
    case "fv": { const dd = ensureDay(); const cur = totals(dd).fv; dd.fvAdj = r1((dd.fvAdj || 0) + Math.max(num(b.dataset.d), -cur)); saveDay(); renderFv(); return renderWeek(); }
    case "sum-bonus": sumBonus = !sumBonus; clearTimeout(sumBonusT); if (sumBonus) sumBonusT = setTimeout(() => { sumBonus = false; renderSum(); }, 5000); return renderSum();
    case "rec-import": return importRecipe(REC.url);
    case "rec-site-add": REC.addOpen = !REC.addOpen; renderRecipes(); return REC.addOpen && $("#rsN").focus();
    case "rec-site-ok": {
      const n = $("#rsN").value.trim().slice(0, 40); let u = $("#rsU").value.trim();
      if (u && !/^https?:\/\//.test(u)) u = "https://" + u;
      if (!n) return $("#rsN").focus(); if (!okUrl(u)) return $("#rsU").focus();
      S.settings.recSites = [...(S.settings.recSites || []), { n, u: u.slice(0, 300) }]; REC.addOpen = false; save(); return renderRecipes();
    }
    case "rec-site-del": S.settings.recSites = (S.settings.recSites || []).filter((_, i) => i !== num(b.dataset.i)); save(); return renderRecipes();
    case "ms-open": MS.open = MS.open === b.dataset.id ? null : b.dataset.id; MS.ing = MS.ingDel = null; return renderMealSheet();
    case "ms-ing": MS.ingDel = null; MS.ing = MS.ing === b.dataset.k ? null : b.dataset.k; return renderMealSheet();
    case "ms-ing-del": return entryIngDel(b.dataset.k);
    case "ms-ing-q": { const inp = b.parentNode.querySelector("input"), q = ingEatQ(ingAt(b.dataset.k)); return entryIngSet(b.dataset.k, Math.max(0, num(inp.value) + num(b.dataset.d) * q.step)); }
    case "ms-tap": {
      if (MS.sel) { const id = b.dataset.id; MS.sel.has(id) ? MS.sel.delete(id) : MS.sel.add(id); if (!MS.sel.size) MS.sel = null; return renderMealSheet(); }
      const en = day().entries.find(x => x.id === b.dataset.id);
      if (en && dishOfEntry(en)) { MS.open = MS.open === en.id ? null : en.id; MS.ing = null; return renderMealSheet(); }
      return openEntryEdit(b.dataset.id);
    }
    case "ms-qty": return openEntryEdit(b.dataset.id);
    case "ms-sel-on": MS.sel = new Set(); return renderMealSheet();
    case "ms-sel-off": MS.sel = null; return renderMealSheet();
    case "ms-sel-del": { const ids = MS.sel; if (!ids?.size) return; if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.innerHTML = TRASH_SVG + " Retirer ?"; return; } const dd = ensureDay(); dd.entries = dd.entries.filter(x => !ids.has(x.id)); MS.sel = null; saveDay(); renderAll(); return toast(`${ids.size} retiré${ids.size > 1 ? "s" : ""}`); }
    case "ms-to-dish": return MS.sel?.size && dishFromEntries(MS.sel);
    case "ee-back": return openMeal(EE?.meal || "dej");
    case "ee-save": return saveEntryEdit();
    case "ms-del": { if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.classList.add("confirm"); b.innerHTML = TRASH_SVG + "<span>Retirer ?</span>"; return; } const dd = ensureDay(), en = dd.entries.find(x => x.id === b.dataset.id); if (!en) return; dd.entries = dd.entries.filter(x => x !== en); MS.open = null; saveDay(); renderMealSheet(); renderAll(); return toast(en.name + " retiré"); }
    case "ms-repl": return replaceForDay(b.dataset.id);
    case "ee-del": { const m = EE?.meal, dd = ensureDay(), en = dd.entries.find(x => x.id === EE?.id); if (!en) return; dd.entries = dd.entries.filter(x => x !== en); saveDay(); openMeal(m); renderAll(); return toast(en.name + " retiré"); }
    case "help": return showHelp(b);
    case "season": closeHelp(); return seasonPick(b.dataset.n);
    case "pn-pick": return openAdd("pn");
    case "pnp-add": { pnAddOne(b.dataset.n);
      if (addState.q) { addState.q = ""; $("#foodSearch").value = ""; } renderFoodList(); return $("#foodSearch")?.focus(); }
    case "season-all": return openSeasonAll();
    case "pn-edit": return openPnItem(b.dataset.id);
    case "pn-save": { const x = pantry().find(y => y.id === b.dataset.id), nm = $("#pnEdit")?.value.trim(), t = $("#pnTags [aria-pressed=true]")?.dataset.t;
      const ex = $("#pnExp")?.value || "";
      const qq = Math.min(99, Math.max(1, r0(num($("#pnQty")?.value, 1))));
      if (x && nm) { x.n = nm.slice(0, 60); if (t) x.t = t; if (qq > 1) x.q = qq; else delete x.q; if (/^\d{4}-\d\d-\d\d$/.test(ex)) x.exp = ex; else delete x.exp; save(); } closeModal(); renderPnAlert(); return renderPantry(); }
    case "pn-low": { const x = pantry().find(y => y.id === b.dataset.id); if (!x) return; x.low = !x.low; if (!x.low) delete x.low; save(); renderPantry();
      b.classList.toggle("on", !!x.low); b.setAttribute("aria-pressed", String(!!x.low)); b.textContent = `🔸 ${x.low ? "Bientôt fini : dans la liste de courses" : "Bientôt fini ? L'ajouter à la liste de courses"}`; return; }
    case "pnu-tog": { const id = b.dataset.id; if (PNU.off.has(id)) PNU.off.delete(id); else PNU.off.add(id); return renderPnUse(); }
    case "pnu-ok": return pnUseApply();
    case "pnu-no": PNU.ids = []; PNU.off = new Set(); return renderPnUse();
    case "pn-goto": S.tab = "plats"; BS.view = "pantry"; renderHeader(); renderBase(); return window.scrollTo(0, 0);
    case "cook-open": return openCook();
    case "cook-ai": return cookAi();
    case "cook-plan": return cookPlan(b.dataset.id);
    case "pn-del": { const x = pantry().find(y => y.id === b.dataset.id); S.settings.pantry = pantry().filter(y => y.id !== b.dataset.id); save(); if (b.closest(".sheet")) closeModal(); renderPantry(); renderPnAlert(); return x && toast(`${x.n} retiré du garde-manger`); }
    case "fv-detail": fvDetail = !fvDetail; return renderFv();
    case "fv-help": fvHelp = !fvHelp; return renderFv();
    case "water-set": { const dd = ensureDay(); dd.water = Math.max(0, num(b.dataset.n)); saveDay(); return renderWater(); }
    case "water": { const dd = ensureDay(); dd.water = Math.max(0, (dd.water || 0) + num(b.dataset.d)); saveDay(); return renderSum(); }
    case "log-open": return openLog(null);
    case "watch-connect": return watchTap(true);
    case "watch-tap": return watchTap(false);
    case "watch-open": return openWatch();
    case "watch-sync": closeModal(); return watchTap(false);
    case "watch-off": if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmer"; return; } return watchOff();
    case "act-edit": { const ac = day().acts.find(x => x.id === b.dataset.id); return ac && openLog(ac); }
    case "recent-log": { const f = LG?.recents?.[num(b.dataset.i)]; if (!f) return; closeModal(); return logFav(f); }
    case "lg-detail": LG.detailOpen = true; renderLog(); return $("#lgDetail")?.focus();
    case "fav-log": { const f = favs().find(x => x.id === b.dataset.id); if (!f) return; if (b.closest(".sheet")) closeModal(); return logFav(f); }
    case "fav-manage": return openFavManage();
    case "fav-del": S.settings.favActs = favs().filter(x => x.id !== b.dataset.id); save(); renderFavManage(); return renderMove();
    case "fav-up": { const i = num(b.dataset.i), a2 = [...favs()]; [a2[i - 1], a2[i]] = [a2[i], a2[i - 1]]; S.settings.favActs = a2; save(); renderFavManage(); return renderMove(); }
    case "lg-type": return logChange(() => { const ac = ACTS.find(x => x.id === b.dataset.id); if (!LG.id && !!ac.group !== !!curAct().group) LG.intensity = defIntensity(ac); if (ac.group) LG.aquaOpen = false; LG.actId = ac.id; LG.renfo = ac.renfo; if (LG.min === curMinDefault) LG.min = curMinDefault = ac.min; LG.comment = ""; if (LG.kcalMode === "claude") LG.kcalMode = "auto"; });
    case "lg-aqua": return logChange(() => { if (curAct().group) { LG.aquaOpen = !LG.aquaOpen; return; } LG.aquaOpen = true; if (!LG.id) LG.intensity = 2; const last = recentActs().find(a => ACTS.find(x => x.id === a.actId)?.group); const ac = ACTS.find(x => x.id === (last?.actId || "aquawork")); LG.actId = ac.id; LG.renfo = ac.renfo; if (LG.min === curMinDefault) LG.min = curMinDefault = ac.min; LG.comment = ""; if (LG.kcalMode === "claude") LG.kcalMode = "auto"; });
    case "lg-min": return logChange(() => { LG.min = num(b.dataset.min); });
    case "lg-int": return logChange(() => { LG.intensity = num(b.dataset.i); });
    case "lg-auto": return logChange(() => { LG.kcalMode = "auto"; LG.comment = ""; });
    case "lg-claude": return askActKcal(b);
    case "lg-save": return saveLog();
    case "lg-del": { if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmer"; return; } const dd = ensureDay(), gone = dd.acts.find(x => x.id === LG.id); if (gone?.wid) dd.watchGone = [...(dd.watchGone || []), gone.wid]; dd.acts = dd.acts.filter(x => x.id !== LG.id); saveDay(); closeModal(); renderAll(); return toast("Activité supprimée"); }
    case "sess-open": return openSession(b.dataset.id);
    case "hist-prev": return shiftPeriod(-1);
    case "hist-next": return shiftPeriod(1);
    case "hist-day": resetZoom(); return openHistDay(b.dataset.k);
    case "vit-tg": S.settings.vitOpen = !S.settings.vitOpen; save(); return renderMicro();
    case "vit-src": VIT.k = VIT.k === b.dataset.k ? null : b.dataset.k; VIT.all = VIT.more = false; return renderMicro();
    case "vit-more": VIT.more = true; return renderMicro();
    case "vit-all": VIT.all = true; return renderMicro();
    case "vit-go": VIT.k = b.dataset.k; VIT.all = VIT.more = false; renderMicro(); $(`#histMicro .vit-r[data-k="${b.dataset.k}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }); return;
    case "hist-open": S.date = b.dataset.k; S.tab = "jour"; closeModal(); renderAll(); return window.scrollTo(0, 0);
    case "del-act": { const dd = ensureDay(); dd.acts = dd.acts.filter(x => x.id !== b.dataset.id); saveDay(); return renderAll(); }
    case "sess-fav": { const id = b.dataset.id, cur = sessFavs(); S.settings.sessFav = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; save(); renderMove();
      if (b.closest(".sheet")) b.textContent = isSessFav(id) ? "⭐ En favori" : "⭐ Favori"; return toast(isSessFav(id) ? "Ajoutée à tes favoris ⭐" : "Retirée des favoris"); }
    case "sess-eq": S.sessEq = b.dataset.eq === "all" || S.sessEq === b.dataset.eq ? "" : b.dataset.eq; return renderMove();
    case "nudge-add": openMealId = null; return openAdd(b.dataset.meal);
    case "nudge-go": if (b.dataset.k === "renfo") { S.tab = "bouger"; renderHeader(); window.scrollTo(0, 0); }
      else { S.tab = "profil"; renderHeader(); setTimeout(() => { const i = $("#qW"); i?.scrollIntoView({ block: "center" }); i?.focus(); }, 60); } return;
    case "nudge-skip": { const d = ensureDay(); d.skip = { ...(d.skip || {}), [b.dataset.meal]: 1 }; saveDay(); renderMeals(); return renderMealNudge(); }
    case "ch-ex": { const k = SESSIONS[challengeNow()].id + b.dataset.k; chEx = chEx === k ? null : k; return renderMove(); }
    case "reroll": challengeIdx = (challengeIdx + 1 + Math.floor(Math.random() * (SESSIONS.length - 1))) % SESSIONS.length; S.settings.challenge = { day: TODAY(), i: challengeIdx }; save(); return renderMove();
    case "start": return startTimer(b.dataset.id);
    case "done-sess": { const s = SESSIONS.find(x => x.id === b.dataset.id); if (!s) return; if (b.closest(".sheet")) closeModal(); return doneSess(s); }
    case "renfo-go": S.sessFilter = "muscle"; S.sessEq = ""; renderMove(); return $("#sessions")?.closest(".card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    case "pause": if (T) { if (T.paused) { T.end = Date.now() + T.paused; T.paused = 0; } else T.paused = Math.max(1, T.end - Date.now()); tick(); } return;
    case "skip": if (T) { T.end = Date.now(); T.paused = 0; tick(); } return;
    case "save-sess": { const s = SESSIONS.find(x => x.id === b.dataset.id); closeModal(); return doneSess(s); }
    case "edit-dish": return openDish(b.dataset.id);
    case "dish-dup": return dupDish(b.dataset.id);
    case "dish-share": return shareDish();
    case "dd-to-base": {
      const f = S.foods[DD.id]; if (!f) return;
      const nid = "b" + uid(), gr = num(f.grams) || num((String(f.portion).match(/(\d+(?:[.,]\d+)?)\s*g(?![a-zà-ÿœ])/) || [])[1]?.replace(",", ".")) || 0;
      S.base[nid] = productToBase(f, gr); delete S.foods[DD.id]; DD = null; save(); renderAll();
      BS.view = "base"; renderBase(); openBase(nid); return toast("Déplacé dans les aliments de base : choisis sa catégorie");
    }
    case "dd-unit-cancel": DD.unitNew = null; return renderDishEd();
    case "dd-unit-ok": {
      const it = DD.ings[num(b.dataset.i)], n = $("#unN").value.trim().slice(0, 30), g = num($("#unG").value);
      if (!n) return $("#unN").focus(); if (!(g > 0)) return $("#unG").focus();
      const u = { n, g: r1(g) }; it.units = [...(it.units || []).filter(x => x.n !== n), u]; it.u = u; it.ml = false; DD.unitNew = null;
      if (it.src && baseFoods(true).some(f => f.id === it.src)) { const cur = S.base[it.src] || {}; S.base[it.src] = { ...cur, units: [...(cur.units || []).filter(x => x.n !== n), u] }; save(); }
      renderDishEd(); return toast(`Unité « ${n} » enregistrée pour ${it.name}`);
    }
    case "dd-photo-del": DD.photo = ""; if (DD.auto) dishAutoSave(); return renderDishEd();
    case "dd-photo-menu": DD.phMenu = !DD.phMenu; return renderDishEd();
    case "dd-serv": DD.serv = Math.max(1, Math.min(50, DD.serv + num(b.dataset.d))); return renderDishEd();
    case "dd-del-ing": DD.ings.splice(num(b.dataset.i), 1); dishAutoSave(); return renderDishEd();
    case "dd-add-ing": return openAdd("ing");
    case "ie-open": return openIngEdit(num(b.dataset.i));
    case "ie-back": IE = null; return showDish();
    case "ie-save": return saveIngEdit();
    case "ie-del": { if (!IE || !DD) return; if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Retirer ?"; return; } DD.ings.splice(IE.i, 1); IE = null; dishAutoSave(); return showDish(); }
    case "ie-unit": if (IE) { IE.unitNew = !IE.unitNew; renderIngEdit(); } return;
    case "ie-unit-ok": {
      const it = IE && DD?.ings[IE.i]; if (!it) return;
      const n = $("#ieUN")?.value.trim().slice(0, 30), g = r1(num($("#ieUG")?.value));
      if (!n) return $("#ieUN").focus(); if (!(g > 0)) return $("#ieUG").focus();
      it.units = [...(it.units || []).filter(u => u.n !== n), { n, g }];
      const amt = IE.Q.amt; IE.Q = ingQ(it); IE.Q.u = IE.Q.units.find(u => u.k === "u" && u.n === n); IE.Q.amt = amt; IE.unitNew = false;
      return renderIngEdit();
    }
    case "ing-back": return showDish();
    case "ing-new": ING.q = addState.q || ""; return openIngNew();
    case "dd-ai": return dishAi("edit");
    case "dd-ai-nophoto": if (DD) { DD.aiFile = null; renderDishEd(); } return;
    case "dd-split": return dishAi("split");
    case "dd-save": return saveDish();
    case "dd-note-del": DD.note = ""; return renderDishEd();
    case "dd-imp": return dishImprove();
    case "dd-imp-close": DD.imp = null; return renderDishEd();
    case "dd-imp-keep": DD.tips = DD.imp.changes || []; DD.imp = null; renderDishEd(); return toast("Astuces gardées : enregistre le plat");
    case "dd-tips-del": DD.tips = []; return renderDishEd();
    case "imp-open": return openImport();
    case "imp-mode": IMPR.mode = b.dataset.m; return renderImportMode();
    case "goto-profil-key": closeModal(); S.tab = "profil"; renderHeader(); return setTimeout(() => { const i = $("#sKey"); i?.scrollIntoView({ block: "center" }); i?.focus(); }, 60);
    case "exp-dishes": return exportDishes();
    case "exp-all": return exportData();
    case "exp-md": return exportMd();
    case "imp-read": return readImport($("#impText").value);
    case "imp-all": IMPR.sel = IMPR.sel.size === IMPR.list.length ? new Set() : new Set(IMPR.list.map((_, i) => i)); return renderImport();
    case "imp-go": return runImport();
    case "dd-imp-new": { const r = DD.imp; S.foods["d" + uid()] = dishRecord({ name: r.name, portion: r.portion, serv: r.servings, ings: r.ings, manual: {}, recipe: "" }); DD = null; save(); closeModal(); renderAll(); return toast("Nouveau plat créé : " + r.name); }
    case "dd-imp-use": { const r = DD.imp; Object.assign(DD, { name: r.name, portion: r.portion, serv: r.servings, ings: r.ings, imp: null, msg: "Recette remplacée par la version améliorée : vérifie puis enregistre." }); return renderDishEd(); }
    case "base-new": return openAdd("base");
    case "base-edit": return openDishToMeal(b.dataset.id, true);
    case "base-open-edit": return openBase(b.dataset.id);
    case "base-reset": delete S.base[b.dataset.id]; save(); closeModal(); renderAll(); return toast("Valeurs d'origine rétablies");
    case "base-hide": S.base[b.dataset.id] = { hidden: true, hiddenOnly: true }; save(); closeModal(); renderAll(); return toast("Aliment masqué");
    case "base-unhide": { const x = S.base[b.dataset.id]; if (x?.custom) delete x.hidden; else delete S.base[b.dataset.id]; save(); return renderAll(); }
    case "base-del": if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmer"; return; } delete S.base[b.dataset.id]; save(); closeModal(); renderAll(); return toast("Aliment supprimé");
    case "base-show-hidden": BS.showHidden = !BS.showHidden; return renderBase();
    case "dish-to-meal": return openDishToMeal(b.dataset.id);
    case "dm-meal": if (DM) { DM.meal = b.dataset.meal; renderDishToMeal(); } return;
    case "dm-add": { if (!DM) return; const Q = DM.Q, m = DM.meal; if (!addFromQ(m, Q)) return; closeModal(); return toast(`${Q.f.name} ajouté au ${mealLabel(m).toLowerCase()} · ${amtTxt(Q)}`); }
    case "dish-del": { const id = b.dataset.id; if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmer la suppression"; return; } keepDishInDays(S.foods[id]); delete S.foods[id]; save(); closeModal(); renderAll(); return toast("Plat supprimé"); }
    case "del-dish": if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Supprimer ?"; return; } keepDishInDays(S.foods[b.dataset.id]); delete S.foods[b.dataset.id]; save(); return renderAll();
    case "recap-close": { const k = weekKeys(new Date().getDay() === 1 ? addDays(TODAY(), -7) : TODAY())[0]; S.settings.recapSeen = k; save(); return renderRecap(); }
    case "recap-open": H.mode = "week"; H.anchor = b.dataset.k; S.tab = "semaine"; renderHeader(); renderWeek(); return window.scrollTo(0, 0);
    case "menu-prev": MENU.off = Math.max(0, MENU.off - 1); return renderMenu();
    case "menu-next": MENU.off = Math.min(3, MENU.off + 1); return renderMenu();
    case "plan-pick": return openPlanPick();
    case "plan-add": { planAdd(menuWeek(), b.dataset.id, MENU.q); renderPlanList(); renderMeals(); return toast(`${S.foods[b.dataset.id]?.name || "Plat"} : ${fr(MENU.q)} part${MENU.q > 1 ? "s" : ""} au menu`); }
    case "plan-q": { const w = menuWeek(), items = weekList(w).map(x => ({ ...x })), x = items[num(b.dataset.i)]; if (!x) return; x.q = Math.max(num(x.eaten, 0), 1, num(x.q, 1) + num(b.dataset.d)); weekSet(w, items); renderMenu(); return renderMeals(); }
    case "plan-del": { const w = menuWeek(), items = [...weekList(w)]; items.splice(num(b.dataset.i), 1); weekSet(w, items); renderMenu(); return renderMeals(); }
    case "plan-eat": {
      // one portion (or what is left when it is about one)
      const w = b.dataset.w, items = weekList(w).map(x => ({ ...x })), x = items[num(b.dataset.i)], f = x && S.foods[x.id]; if (!f) return;
      const left = planLeft(x), q = left <= 1.5 ? left : 1;
      x.eaten = r1(num(x.eaten, 0) + q); weekSet(w, items); addEntry(b.dataset.meal, f, q); return toast(`${f.name} ajouté`);
    }
    case "shop-open": return openShop();
    case "shop-reset": S.settings.shopDone = {}; shopExtra().forEach(x => { x.done = false; }); save(); return renderShop();
    case "shop-x-add": return shopAddExtra();
    case "shop-x-del": e.preventDefault(); S.settings.shopExtra = shopExtra().filter(x => x.id !== b.dataset.id); save(); return renderShop();
    case "shop-copy": navigator.clipboard?.writeText(shopText()).then(() => toast("Liste copiée"), () => toast("Copie impossible")); return;
    case "shop-share": navigator.share?.({ title: "Courses", text: shopText() }).catch(() => {}); return;
    case "rem-meal-cal": REM_MEALCAL = !REM_MEALCAL; return renderReminders();
    case "rem-add": window.open(remLink(b.dataset.id), "_blank", "noopener"); return;
    case "badge": { const x = badgeList().find(y => y.id === b.dataset.id); if (x) toast(`${x.icon} ${x.name} : ${x.desc}${x.got ? " ✓" : ` (${x.cur}/${x.goal})`}`); return; }
    case "wc": WC.k = b.dataset.k; return renderWeightCard();
    case "libra": return libraWeigh();
    case "libra-prof": return libraProfiles();
    case "lp-ask": if (LP) { LP.ask = b.dataset.uid || null; renderLP(); } return;
    case "lp-del": return lpDelete(b.dataset.uid);
    case "toast-act": { const f = toastFn; toastFn = null; toastNext = ""; $("#toastRoot").innerHTML = ""; clearTimeout(toastT); return f?.(); }
    case "q-weigh": { const v = num($("#qW").value); if (!(v >= 20 && v <= 300)) { toast("Indique ton poids en kg."); return $("#qW").focus(); }
      addMeasure(TODAY(), { poids: v }); WC.k = "poids"; save(); fillSettings(); renderAll(); return toast(`${fr(v)} kg noté`); }
    case "del-measure": { const m = S.measures[b.dataset.id], w = S.settings.watch;
      if (m?.gh && w) w.bodyGone = [...new Set([...(w.bodyGone || []), m.date])].slice(-20); // the next sync must not bring it back
      delete S.measures[b.dataset.id];
      const latest = measureSeries().filter(x => num(x.poids) > 0).at(-1); if (latest) S.settings.weight = num(latest.poids);
      save(); fillSettings(); return renderAll(); }
    case "ib-edit": editingInbody = true; return renderProf();
    case "ib-cancel": editingInbody = false; return renderProf();
    case "ib-save": {
      const ib = { ...(S.settings.inbody || {}) }; IB_FIELDS.forEach(([k, , type]) => { const v = $("#ib_" + k).value; ib[k] = type ? v : (v === "" ? null : num(v)); });
      if (!ib.poids) { $("#ib_poids").focus(); return; }
      S.settings.inbody = ib; S.settings.weight = ib.poids; if (ib.bmr) S.settings.bmr = ib.bmr;
      editingInbody = false; save(); fillSettings(); renderAll(); return toast("Bilan enregistré");
    }
  }
});
$$("nav.tabs button").forEach(btn => btn.addEventListener("click", () => { S.tab = btn.dataset.tab; renderHeader(); window.scrollTo(0, 0); }));
$("#prevDay").onclick = () => { S.date = addDays(S.date, -1); renderAll(); };
$("#nextDay").onclick = () => { if (S.date < addDays(TODAY(), DAYS_AHEAD)) { S.date = addDays(S.date, 1); renderAll(); } };
$("#dateLabel").onclick = () => { S.date = TODAY(); renderAll(); };
$("#themeChips").addEventListener("click", e => { const c = e.target.closest("[data-theme-pick]"); if (c) { S.settings.theme = c.dataset.themePick; save(); applyTheme(); } });
$("#sessFilter").addEventListener("click", e => { const c = e.target.closest(".chip[data-f]"); if (c) { S.sessFilter = c.dataset.f; renderMove(); } });
$("#newDish").onclick = () => openDish(null);
$("#detMode").onclick = e => { const c = e.target.closest("[data-dm]"); if (c) { DT.mode = c.dataset.dm; renderHistCharts(); } };
$("#histMode").onclick = e => { const c = e.target.closest("[data-hm]"); if (c) { H.mode = c.dataset.hm; H.anchor = null; renderWeek(); } };
$(".pv-row").onclick = e => { const c = e.target.closest("[data-pv]"); if (c) { BS.view = c.dataset.pv; renderBase(); } };
$("#baseSearch").addEventListener("input", e => { BS.q = e.target.value; renderBase(); });
$("#dishSearch").addEventListener("input", e => { DS.q = e.target.value; renderDishes(); });

$("#dishFilter").onclick = e => { const c = e.target.closest("[data-df]"); if (c) { DS.f = c.dataset.df; renderDishes(); } };
$("#dishSort").onclick = e => { const c = e.target.closest("[data-ds]"); if (c) { DS.sort = c.dataset.ds; renderDishes(); } };
$("#exportBtn").onclick = exportData;
$("#importFile").onchange = e => { const f = e.target.files[0]; if (f) importData(f); e.target.value = ""; };

$("#wShow").onchange = saveWater;
$("#fvShow").onchange = saveFv;
$("#fvGoal").onchange = saveFv;
$("#wGoal").onchange = saveWater;
$("#wMl").onchange = saveWater;
// steppers (− value +) of the Profil settings
document.addEventListener("click", e => {
  const b = e.target.closest("[data-step]"); if (!b) return;
  const inp = $("#" + b.dataset.step); if (!inp) return;
  inp.value = Math.min(num(inp.max, 1e9), Math.max(num(inp.min, 0), num(inp.value) + num(b.dataset.d)));
  inp.dispatchEvent(new Event("change", { bubbles: true }));
});
$("#wMlChips").onclick = e => { const c = e.target.closest("[data-ml]"); if (!c) return; $("#wMl").value = c.dataset.ml; saveWater(); };
$("#sPrefs").onchange = e => { S.settings.prefs = e.target.value.slice(0, 1500); save(); toast("Goûts enregistrés"); };
$("#testKey").onclick = async () => {
  const k = $("#sKey").value.trim(), st = $("#keyStatus"), btn = $("#testKey");
  S.settings.apiKey = k; save();
  if (!k) { st.textContent = "Clé effacée."; return; }
  btn.disabled = true; st.textContent = "Test en cours…";
  try { await (await AI()).testKey(k); st.textContent = "Clé valide, Claude répond."; } catch (e) { st.textContent = await aiMessage(e); }
  btn.disabled = false;
};
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.wasToday && S.date !== TODAY()) { S.date = TODAY(); renderAll(); } S.wasToday = S.date === TODAY(); });

/* ---------- boot ---------- */
load();
// Seeds now count as fruit/veg (30 g = 1 portion): update what was saved before.
if (!S.settings.seedFv) {
  const SEEDS = /^(graines?|sésame|chia\b|lin\b)/i, PER_G = 0.033, fixed = new Map();
  for (const [id, o] of Object.entries(S.base)) if (SEEDS.test(o.name || "") && !(o.fv > 0) && o.grams > 0) o.fv = r1(o.grams * PER_G);
  for (const f of Object.values(S.foods)) {
    if (!f.ings?.length) continue;
    let ch = false;
    for (const it of f.ings) if (SEEDS.test(it.name) && !(it.b?.fv > 0)) { it.b.fv = it.unit === "x" ? 0.5 : PER_G; ch = true; }
    if (ch) { f.fv = r1(ingTotal(f.ings).fv / Math.max(1, num(f.serv, 1))); fixed.set(f.name.toLowerCase(), f.fv); }
  }
  for (const dd of Object.values(S.days)) for (const e of dd.entries || []) {
    const nm = String(e.name).toLowerCase();
    if (fixed.has(nm) && fixed.get(nm) > (e.fv || 0)) e.fv = fixed.get(nm);
    else if (SEEDS.test(e.name) && !(e.fv > 0)) { const a = entryAmount(e); e.fv = r1(a ? a.g0 * PER_G : 0.5); }
  }
  S.settings.seedFv = true; save();
}
if (!S.settings.seededPdj) {
  for (const [id, f] of Object.entries(STARTER_DISHES)) if (!S.foods[id]) S.foods[id] = { ...f };
  S.settings.seededPdj = true; save();
}
if (!S.settings.dishTypes) { for (const k of ["pdj", "pdjw"]) if (S.foods[k] && !S.foods[k].type) S.foods[k].type = "pdj"; S.settings.dishTypes = true; save(); }
if (!S.settings.dishTypesMulti) { for (const f of Object.values(S.foods)) if (f.type && !f.types) { f.types = [f.type]; delete f.type; } S.settings.dishTypesMulti = true; save(); }
if (!S.settings.productsInBase) { // scanned products are base foods, not dishes
  for (const [id, f] of Object.entries(S.foods)) if (f.ean && !f.ings?.length && !S.base[id]) { S.base[id] = productToBase(f, num(f.grams)); delete S.foods[id]; }
  S.settings.productsInBase = true; save();
}
if (!S.settings.pdjIngs) { // give the usual breakfasts their ingredient list (same totals: 589 / 647 kcal)
  const mk = list => list.map(([id, q]) => { const f = FOODS.find(x => x.id === id), it = ingFromFood(f); return { ...it, amount: it.unit === "g" ? q * f.grams : q }; });
  const base = [["lait", 1], ["poulain", 1], ["vanh", 1], ["chocep", 1], ["brioche", 2], ["patetart", 2]];
  if (S.foods.pdj && !S.foods.pdj.ings?.length) S.foods.pdj.ings = mk(base);
  if (S.foods.pdjw && !S.foods.pdjw.ings?.length) S.foods.pdjw.ings = mk([...base, ["whey", 1]]);
  S.settings.pdjIngs = true; save();
}
applyTheme();
S.tab = "jour"; // always open on Assiette; a banner points to Profil while it is empty
S.wasToday = true;

fillSettings();
S.celeQuiet = true; renderAll(); celebrate();
// celebrations stay muted only during start-up: even if the photo store never answers, they come back after 3 s
const celeOn = setTimeout(() => { S.celeQuiet = false; }, 3000);
Promise.race([loadPhotos(), new Promise(r => setTimeout(r, 3000))]).then(() => { if (!S.loadFailed) { migrateNuts(); migrateSprouts(); migrateSeeds(); } renderAll(); celebrate(); clearTimeout(celeOn); S.celeQuiet = false; if (!S.loadFailed) { save(); migrateOffFv(); } });
sharedRecipe();
restoreDishDraft();
sharedDish(); sharedMeal();
window.addEventListener("hashchange", () => { sharedDish(); sharedMeal(); });
// the watch syncs on its own when the app opens or comes back (if the Google sign-in is still valid)
if (watchOn()) setTimeout(() => watchSync(true), 1500);
document.addEventListener("visibilitychange", () => { if (!document.hidden && watchOn() && Date.now() - (S.settings.watch.at || 0) > 5 * 60e3) watchSync(true); });
window.addEventListener("pagehide", keepDishDraft);
window.addEventListener("pageshow", e => { if (e.persisted) try { localStorage.removeItem("dishDraft"); } catch { /* blocked */ } }); // the phone may also close the app in the background
// load Claude's code once the app is idle: a later update of the site can then no longer break it mid-use
setTimeout(() => { if (navigator.onLine) AI().catch(() => {}); }, 2500);
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
