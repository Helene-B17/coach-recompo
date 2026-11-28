import "./style.css";
import { FOODS, CATS, MEALS, IDEAS, ACTS, SESSIONS, sessSec, REST_STEPS, DEFAULTS } from "./data.js";
// Claude SDK is loaded on first use so the app opens fast.
let aiMod = null;
const AI = () => { if (!aiMod) aiMod = import("./ai.js"); return aiMod; };
const aiMessage = async e => { try { return (await AI()).aiMessage(e); } catch (x) { return "Pas de connexion internet. Réessaie quand tu es en ligne."; } };
import { canScanLive, startScanner, lookupBarcode } from "./barcode.js";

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
const S = { date: TODAY(), tab: "jour", days: {}, foods: {}, measures: {}, settings: { ...DEFAULTS }, lastBackup: null, sessFilter: "all" };
const emptyDay = k => ({ date: k, entries: [], acts: [], water: 0 });
const day = (k = S.date) => S.days[k] || emptyDay(k);
const ensureDay = (k = S.date) => S.days[k] || (S.days[k] = emptyDay(k));

function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const o = JSON.parse(raw);
    S.days = o.days || {}; S.foods = o.foods || {}; S.measures = o.measures || {};
    S.settings = { ...DEFAULTS, ...(o.settings || {}) }; S.lastBackup = o.lastBackup || null;
  } catch (e) { toast("Impossible de lire les données enregistrées."); }
}
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ days: S.days, foods: S.foods, measures: S.measures, settings: S.settings, lastBackup: S.lastBackup })); }
    catch (e) { toast("Espace plein : fais une sauvegarde puis supprime d'anciens plats."); }
  }, 150);
  askPersist();
}
let persistAsked = false;
function askPersist() { if (persistAsked) return; persistAsked = true; navigator.storage?.persist?.().catch(() => {}); }
const saveDay = () => save();

/* ---------- calculations ---------- */
const actKcal = (met, min) => r0(met * 3.5 * S.settings.weight / 200 * min);
function totals(d) {
  const t = { kcal: 0, p: 0, g: 0, l: 0 };
  for (const e of d.entries) { const q = num(e.qty, 1); t.kcal += e.kcal * q; t.p += e.p * q; t.g += e.g * q; t.l += e.l * q; }
  return t;
}
function targets(d) {
  const s = S.settings;
  const act = d.acts.reduce((a, x) => a + (x.kcal || 0), 0);
  const base = r0(s.bmr * s.factor - s.deficit);
  const kcal = base + r0(act * s.actShare / 100);
  const p = r0(s.protPerKg * s.weight);
  const l = r0(kcal * s.fatPct / 100 / 9);
  const g = Math.max(0, r0((kcal - p * 4 - l * 9) / 4));
  return { kcal, p, g, l, base, act };
}
function defaultMeal() { const h = new Date().getHours(); return h < 10 ? "pdj" : h < 15 ? "dej" : h < 18 ? "gouter" : "diner"; }
const mealLabel = m => MEALS.find(x => x[0] === m)[1];
function allFoods() {
  const mine = Object.entries(S.foods).map(([id, f]) => ({ ...f, id: "mes:" + id, cat: "mes" }));
  return [...mine, ...FOODS.filter(f => !S.foods[f.id])];
}
function recentFoods() {
  const seen = new Set(), out = [];
  for (const k of Object.keys(S.days).sort().reverse()) {
    for (const e of [...(S.days[k].entries || [])].reverse()) {
      const key = e.name.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
      out.push({ id: "rec:" + key, name: e.name, portion: e.portion, kcal: e.kcal, p: e.p, g: e.g, l: e.l, cat: "recent" });
      if (out.length >= 20) return out;
    }
  }
  return out;
}
function addEntry(meal, f, qty = 1) {
  ensureDay().entries.push({ id: uid(), meal, name: String(f.name).slice(0, 120), portion: String(f.portion || "").slice(0, 120), qty, kcal: r0(f.kcal), p: r1(f.p), g: r1(f.g), l: r1(f.l) });
  saveDay(); renderAll();
}
function logAct(name, min, met, type) {
  ensureDay().acts.push({ id: uid(), name, min, kcal: actKcal(met, min), type });
  saveDay(); renderAll();
}

/* ---------- render: header ---------- */
function renderHeader() {
  const t = TODAY();
  $("#dateLabel").textContent = S.date === t ? "Aujourd'hui" : S.date === addDays(t, -1) ? "Hier" : dateOf(S.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  $("#nextDay").disabled = S.date >= t;
  $$("nav.tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === S.tab)));
  ["jour", "plats", "bouger", "semaine", "profil"].forEach(t2 => { $("#tab-" + t2).hidden = t2 !== S.tab; });
}

/* ---------- render: summary (Yazio-style: eaten | remaining ring | activity, then 3 macro columns) ---------- */
function renderSum() {
  const d = day(), t = totals(d), tg = targets(d);
  const pct = Math.min(1, t.kcal / tg.kcal), C = 2 * Math.PI * 62;
  const left = tg.kcal - r0(t.kcal), over = left < -tg.kcal * 0.08;
  const col = (k, v, target, color) => `<div class="yzm"><span class="yzm-l">${k}</span><div class="bar mini"><i style="width:${target ? Math.min(100, v / target * 100) : 0}%;background:${color}"></i></div><span class="num yzm-v">${r0(v)} / ${target} g</span></div>`;
  $("#sum").innerHTML = `
    <div class="yz">
      <div class="yz-side"><b class="num">${r0(t.kcal)}</b><span>Mangé</span></div>
      <div class="ring" role="img" aria-label="${r0(t.kcal)} kcal mangées sur ${tg.kcal}">
        <svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="62" fill="none" stroke="var(--sunk)" stroke-width="11"/>
        <circle cx="75" cy="75" r="62" fill="none" stroke="${over ? "var(--warn)" : "var(--accent)"}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 75 75)"/></svg>
        <div class="c"><span class="big num">${Math.abs(left)}</span><span class="muted small">${left >= 0 ? "restantes" : "en trop"}</span></div>
      </div>
      <div class="yz-side"><b class="num">${tg.act}</b><span>Activité</span></div>
    </div>
    <div class="yz-macros">
      ${col("Protéines", t.p, tg.p, "var(--prot)")}
      ${col("Glucides", t.g, tg.g, "var(--carb)")}
      ${col("Lipides", t.l, tg.l, "var(--fat)")}
    </div>`;
  renderWater();
}
function renderWater() {
  const card = $("#water"); card.hidden = S.settings.waterShow === false; if (card.hidden) return;
  const n = day().water || 0, goal = S.settings.waterGoal || 8, slots = Math.max(goal, n), ml = S.settings.waterMl || 250;
  const glass = i => `<button class="glass ${i < n ? "on" : ""}" data-act="water-set" data-n="${i === n - 1 ? i : i + 1}" aria-label="${i + 1} verre${i ? "s" : ""}"><svg viewBox="0 0 24 24"><path class="w" d="M6.6 9h10.8l-1.2 12H7.8z"/><path d="M5 3h14l-2 18H7z"/></svg></button>`;
  $("#water").innerHTML = `<div class="card-h"><h2>Eau</h2><span class="muted small num">${n} / ${goal} verres · ${String(r1(n * ml / 1000)).replace(".", ",")} / ${String(r1(goal * ml / 1000)).replace(".", ",")} L</span></div>
    <div class="glasses">${Array.from({ length: slots }, (_, i) => glass(i)).join("")}${n >= goal ? `<button class="glass more" data-act="water" data-d="1" aria-label="Un verre de plus">+</button>` : ""}</div>`;
}

/* ---------- render: protein ideas (bottom of the page) ---------- */
function renderIdeas() {
  const d = day(), t = totals(d), tg = targets(d), gap = r0(tg.p - t.p), card = $("#ideas");
  if (gap <= 5) { card.innerHTML = `<h2>Idées protéinées</h2><p class="muted small">Protéines atteintes aujourd'hui (${r0(t.p)} g). Bravo !</p>`; return; }
  const eaten = new Set(d.entries.map(e => e.name)), target = Math.min(gap, 25);
  const list = IDEAS.map(([id, tip]) => ({ f: FOODS.find(x => x.id === id), tip })).filter(x => x.f && !eaten.has(x.f.name))
    .sort((a, b) => Math.abs(a.f.p - target) - Math.abs(b.f.p - target)).slice(0, 4);
  const meal = defaultMeal();
  card.innerHTML = `
    <div class="card-h"><h2>Idées protéinées</h2><span class="small num" style="color:var(--prot);font-weight:700">il manque ${gap} g</span></div>
    <p class="muted small">Un clic ajoute l'idée au ${esc(mealLabel(meal).toLowerCase())}.</p>
    <div class="ideas">${list.map(x => `<button class="idea" data-act="idea" data-id="${x.f.id}" data-meal="${meal}"><span><b>${esc(x.f.name)}</b> <span class="muted small">${esc(x.f.portion)}</span></span><span class="p num">+${x.f.p} g protéines · ${x.f.kcal} kcal</span><span class="muted small">${esc(x.tip)}</span></button>`).join("")}</div>`;
}

/* ---------- render: meals (compact rows; tap a row for details) ---------- */
const MEAL_ICON = { pdj: "☕", dej: "🥗", gouter: "🍎", diner: "🍲" };
const MEAL_SHARE = { pdj: 0.25, dej: 0.35, gouter: 0.10, diner: 0.30 };
const mealSub = (d, m) => d.entries.filter(e => e.meal === m).reduce((a, e) => ({ k: a.k + e.kcal * e.qty, p: a.p + e.p * e.qty, g: a.g + e.g * e.qty, l: a.l + e.l * e.qty }), { k: 0, p: 0, g: 0, l: 0 });
function renderMeals() {
  const d = day(), tg = targets(d);
  $("#meals").innerHTML = `<h2>Repas</h2>` + MEALS.map(([m, label]) => {
    const es = d.entries.filter(e => e.meal === m), sub = mealSub(d, m);
    const names = es.map(e => e.name).join(", ");
    const quick = m === "pdj" && !es.length ? `<button class="linkbtn" data-act="quick" data-id="pdj" data-meal="pdj">+ Mon petit-déj habituel</button>` : "";
    return `<div class="mrow2" data-act="open-meal" data-meal="${m}" role="button" tabindex="0" aria-label="Détail ${esc(label)}">
      <span class="mic" aria-hidden="true">${MEAL_ICON[m]}</span>
      <span class="mtx"><b>${label}</b>
        <span class="muted small num">${r0(sub.k)} / ${r0(tg.kcal * MEAL_SHARE[m])} kcal</span>
        ${names ? `<span class="muted small ell">${esc(names)}</span>` : quick}
      </span>
      <button class="plus" data-act="open-add" data-meal="${m}" aria-label="Ajouter au ${esc(label.toLowerCase())}">+</button>
    </div>`;
  }).join("");
}

/* ---------- meal detail sheet ---------- */
let openMealId = null;
function openMeal(m) {
  openModal(sheet(mealLabel(m), `<div id="mealSheet"></div>`), () => { openMealId = null; });
  openMealId = m;
  renderMealSheet();
}
function renderMealSheet() {
  const el = $("#mealSheet"); if (!el || !openMealId) return;
  const m = openMealId, d = day(), tg = targets(d), es = d.entries.filter(e => e.meal === m), sub = mealSub(d, m);
  const y = S.days[addDays(S.date, -1)], yHas = y && y.entries.some(e => e.meal === m);
  const mac = (k, v, c) => `<div class="ms-m"><b class="num" style="color:${c}">${r0(v)} g</b><span class="muted small">${k}</span></div>`;
  el.innerHTML = `
    <div class="ms-top"><div class="ms-m"><b class="num">${r0(sub.k)}</b><span class="muted small">kcal / ${r0(tg.kcal * MEAL_SHARE[m])}</span></div>
      ${mac("Protéines", sub.p, "var(--prot)")}${mac("Glucides", sub.g, "var(--carb)")}${mac("Lipides", sub.l, "var(--fat)")}</div>
    ${macroStack(sub.p, sub.g, sub.l)}
    <div class="ms-list">${es.length ? es.map(e => `<div class="ms-e">
        <div class="ms-n"><b>${esc(e.name)}</b><span class="muted small">${esc(e.portion)}</span></div>
        <b class="num ms-kc">${r0(e.kcal * e.qty)} kcal</b>
        <div class="ms-ctl"><div class="qty"><button data-act="qty" data-id="${e.id}" data-d="-0.5" aria-label="Moins">−</button><span class="num">×${e.qty}</span><button data-act="qty" data-id="${e.id}" data-d="0.5" aria-label="Plus">+</button></div>
          <button class="btn ghost sm danger" data-act="del-entry" data-id="${e.id}">Supprimer</button></div>
      </div>`).join("") : `<p class="muted small">Rien pour l'instant.</p>`}</div>
    <div class="actions">
      <button class="btn primary sm" data-act="open-add" data-meal="${m}">+ Ajouter</button>
      <button class="btn sm" data-act="scan" data-meal="${m}">Code-barre</button>
      ${m === "pdj" ? `<button class="btn soft sm" data-act="quick" data-id="pdj" data-meal="pdj">Petit-déj habituel</button><button class="btn soft sm" data-act="quick" data-id="pdjw" data-meal="pdj">+ whey</button>` : ""}
      ${yHas ? `<button class="btn ghost sm" data-act="copy-y" data-meal="${m}">Comme hier</button>` : ""}
    </div>`;
}

function macroStack(p, g, l) {
  const kp = p * 4, kg = g * 4, kl = l * 9, kt = kp + kg + kl;
  if (!kt) return "";
  return `<div class="stack" role="img" aria-label="Protéines ${r1(p)} g, glucides ${r1(g)} g, lipides ${r1(l)} g"><i style="width:${kp / kt * 100}%;background:var(--prot)"></i><i style="width:${kg / kt * 100}%;background:var(--carb)"></i><i style="width:${kl / kt * 100}%;background:var(--fat)"></i></div>`;
}
/* ---------- render: move ---------- */
let challengeIdx = Math.floor(Math.random() * SESSIONS.length);
function weekKeys(k) { const d = dateOf(k); const dow = (d.getDay() + 6) % 7; const mon = addDays(k, -dow); return Array.from({ length: 7 }, (_, i) => addDays(mon, i)); }
function renderMove() {
  const d = day(), tg = targets(d), s = SESSIONS[challengeIdx];
  $("#challenge").innerHTML = `
    <span class="label">Défi du moment</span>
    <h2>${esc(s.name)} · ${Math.round(sessSec(s) / 60)} min</h2>
    <span class="muted">${esc(s.when)}. ${esc(s.steps.filter(x => !REST_STEPS.has(x[0])).map(x => x[0]).slice(0, 3).join(", "))}.</span>
    <div class="actions"><button class="btn" data-act="start" data-id="${s.id}">Lancer le minuteur</button><button class="btn ghost" data-act="reroll">Autre défi</button></div>`;
  const mins = d.acts.reduce((a, x) => a + x.min, 0);
  const wk = weekKeys(S.date), muscleDays = wk.map(k => (S.days[k]?.acts || []).some(a => a.type === "muscle")), nMuscle = muscleDays.filter(Boolean).length;
  $("#moveToday").innerHTML = `
    <div class="card-h"><h2>Bouger aujourd'hui</h2><span class="pill num">${mins} min · ${tg.act} kcal</span></div>
    ${d.acts.length ? `<div class="est">${d.acts.map(a => `<div class="est-item"><span><b>${esc(a.name)}</b> <span class="tag ${a.type}">${a.type}</span></span><span class="num">${a.min} min · ${a.kcal} kcal</span><button class="btn ghost sm" data-act="del-act" data-id="${a.id}" aria-label="Supprimer">✕</button></div>`).join("")}</div>` : `<p class="muted small">Rien de noté pour l'instant. Choisis une activité et une durée :</p>`}
    <div class="quick">${ACTS.map(a => `<div class="quick-row"><b>${esc(a.name)}</b><div class="chips">${a.mins.map(m => `<button class="chip num" data-act="log" data-id="${a.id}" data-min="${m}">${m} min</button>`).join("")}</div></div>`).join("")}</div>
    <div class="card-h"><span><b>Renforcement cette semaine</b><br><span class="muted small">objectif 3 jours, c'est ce qui fait gagner du muscle</span></span>
      <span class="dots">${wk.map((k, i) => `<i class="${muscleDays[i] ? "on" : ""}">${"LMMJVSD"[i]}</i>`).join("")}</span></div>
    <span class="pill ${nMuscle >= 3 ? "ok" : ""} num" style="justify-self:start">${nMuscle}/3 jours avec du muscle</span>`;
  const f = S.sessFilter;
  $("#sessions").innerHTML = SESSIONS.filter(x => f === "all" || (f === "short" ? sessSec(x) <= 180 : x.type === f)).map(x => `<div class="sess">
      <div class="meta"><span class="tag ${x.type}">${x.type}</span><span class="tag num">${Math.max(1, Math.round(sessSec(x) / 60))} min</span></div>
      <h3>${esc(x.name)}</h3><span class="muted small">${esc(x.when)}</span>
      <div class="actions"><button class="btn primary sm" data-act="start" data-id="${x.id}">Lancer</button><button class="btn sm" data-act="done-sess" data-id="${x.id}">Déjà fait ✓</button></div>
    </div>`).join("");
  $$("#sessFilter .chip").forEach(c => c.setAttribute("aria-pressed", String(c.dataset.f === f)));
}

/* ---------- render: week ---------- */
function barChart(el, rows, opts) {
  const W = 700, H = 220, L = 44, R = 10, T = 14, B = 30, iw = W - L - R, ih = H - T - B;
  const max = Math.max(opts.min || 0, ...rows.map(r => Math.max(r.v + (r.v2 || 0), r.t || 0))) * 1.12 || 1;
  const ticks = []; for (let v = 0; v <= max; v += opts.tick) ticks.push(v);
  const bw = iw / rows.length, w = Math.min(46, bw * 0.56), y = v => T + ih - v / max * ih;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label)}">`;
  ticks.forEach(v => { s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--muted)">${v}</text>`; });
  rows.forEach((r, i) => {
    const cx = L + bw * i + bw / 2;
    if (r.v > 0) s += `<rect x="${cx - w / 2}" y="${y(r.v)}" width="${w}" height="${Math.max(0, y(0) - y(r.v))}" rx="5" fill="${r.color || opts.color}"/>`;
    if (r.v2 > 0) s += `<rect x="${cx - w / 2}" y="${y(r.v + r.v2)}" width="${w}" height="${Math.max(0, y(r.v) - y(r.v + r.v2))}" rx="5" fill="${opts.color2}"/>`;
    if (r.t) s += `<line x1="${cx - w / 2 - 5}" x2="${cx + w / 2 + 5}" y1="${y(r.t)}" y2="${y(r.t)}" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/>`;
    s += `<text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="13" fill="${r.today ? "var(--ink)" : "var(--muted)"}" font-weight="${r.today ? 700 : 400}">${esc(r.label)}</text>`;
  });
  el.innerHTML = s + "</svg>";
}
function renderWeek() {
  const rows = Array.from({ length: 7 }, (_, i) => addDays(S.date, i - 6)).map(k => { const d = day(k); return { d, t: totals(d), tg: targets(d), label: dateOf(k).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "") + " " + dateOf(k).getDate(), today: k === S.date }; });
  barChart($("#chartKcal"), rows.map(r => ({ label: r.label, v: r.t.kcal, t: r.tg.kcal, today: r.today, color: r.t.kcal > r.tg.kcal * 1.08 ? "var(--warn)" : "var(--accent)" })), { tick: 500, min: 1800, color: "var(--accent)", label: "Calories sur 7 jours" });
  barChart($("#chartProt"), rows.map(r => ({ label: r.label, v: r.t.p, t: r.tg.p, today: r.today })), { tick: 25, min: 100, color: "var(--prot)", label: "Protéines sur 7 jours" });
  barChart($("#chartMove"), rows.map(r => ({ label: r.label, v: r.d.acts.filter(a => a.type !== "muscle").reduce((a, x) => a + x.min, 0), v2: r.d.acts.filter(a => a.type === "muscle").reduce((a, x) => a + x.min, 0), today: r.today })), { tick: 15, min: 45, color: "var(--accent)", color2: "var(--prot)", label: "Minutes d'activité sur 7 jours" });
  const logged = rows.filter(r => r.d.entries.length), n = logged.length || 1;
  const avgK = r0(logged.reduce((a, r) => a + r.t.kcal, 0) / n), avgP = r0(logged.reduce((a, r) => a + r.t.p, 0) / n);
  const protHit = logged.filter(r => r.t.p >= r.tg.p * 0.9).length;
  const mins = rows.reduce((a, r) => a + r.d.acts.reduce((b, x) => b + x.min, 0), 0);
  const tgK = logged.length ? r0(logged.reduce((a, r) => a + r.tg.kcal, 0) / n) : targets(day()).kcal;
  $("#weekStats").innerHTML = `<div class="card-h"><h2>7 derniers jours</h2><span class="muted small">${logged.length} jour${logged.length > 1 ? "s" : ""} renseigné${logged.length > 1 ? "s" : ""}</span></div>
    <div class="stats">
      <div class="stat"><span class="label">Calories / jour</span><b class="num">${logged.length ? avgK : "–"}</b><span class="muted small num">objectif ≈ ${tgK}</span></div>
      <div class="stat"><span class="label">Protéines / jour</span><b class="num" style="color:var(--prot)">${logged.length ? avgP + " g" : "–"}</b><span class="muted small num">objectif ${targets(day()).p} g</span></div>
      <div class="stat"><span class="label">Jours protéines OK</span><b class="num">${protHit}/${logged.length}</b><span class="muted small">au moins 90 % de la cible</span></div>
      <div class="stat"><span class="label">Minutes actives</span><b class="num">${mins}</b><span class="muted small num">${rows.reduce((a, r) => a + r.d.acts.filter(x => x.type === "muscle").length, 0)} séances muscle</span></div>
    </div>`;
}

/* ---------- render: profile ---------- */
let editingInbody = false;
const IB_FIELDS = [["date", "Date du bilan", "date"], ["poids", "Poids (kg)"], ["tgc", "Masse grasse (%)"], ["mg", "Masse grasse (kg)"], ["mms", "Muscle MMS (kg)"], ["visc", "Graisse viscérale (niveau)"], ["bmr", "Métabolisme de base (kcal)"], ["eau", "Eau corporelle (L)"], ["score", "Score InBody"], ["cibleMg", "Objectif gras (kg, ex. -7.8)"], ["cibleMuscle", "Objectif muscle (kg, ex. 7.9)"]];
function renderProfile() {
  const ib = S.settings.inbody, tg = targets(day());
  const card = $("#inbody");
  if (!ib || editingInbody) {
    card.innerHTML = `<div class="card-h"><h2>Mon bilan corporel</h2>${ib ? `<button class="btn ghost sm" data-act="ib-cancel">Annuler</button>` : ""}</div>
      <p class="muted small">Recopie ton dernier bilan InBody. Le poids et le métabolisme de base servent à calculer tes besoins.</p>
      <div class="form-grid">${IB_FIELDS.map(([k, lab, type]) => `<div class="field"><label for="ib_${k}">${lab}</label><input type="${type || "number"}" id="ib_${k}" ${type ? "" : 'step="0.1" inputmode="decimal"'} value="${esc(ib?.[k] ?? "")}"></div>`).join("")}</div>
      <div><button class="btn primary sm" data-act="ib-save">Enregistrer le bilan</button></div>`;
  } else {
    const stat = (lab, val, st, cls) => `<div class="stat"><span class="label">${lab}</span><b class="num">${val}</b>${st ? `<span class="st ${cls}">${st}</span>` : ""}</div>`;
    card.innerHTML = `<div class="card-h"><h2>Ton point de départ</h2><button class="btn ghost sm" data-act="ib-edit">Modifier</button></div>
      <span class="muted small">Bilan du ${esc(ib.date ? fmtDate(ib.date) : "–")}${ib.score ? ` · score ${esc(ib.score)}/100` : ""}</span>
      <div class="stats">
        ${stat("Poids", esc(ib.poids) + " kg")}
        ${ib.tgc ? stat("Masse grasse", esc(ib.tgc) + " %", ib.tgc > 32 ? "élevée" : ib.tgc > 28 ? "un peu haute" : "dans la norme", ib.tgc > 28 ? "hi" : "ok") : ""}
        ${ib.mms ? stat("Muscle (MMS)", esc(ib.mms) + " kg") : ""}
        ${ib.visc ? stat("Graisse viscérale", "niveau " + esc(ib.visc), ib.visc >= 10 ? "limite haute" : "correcte", ib.visc >= 10 ? "hi" : "ok") : ""}
        ${ib.bmr ? stat("Métabolisme de base", esc(ib.bmr) + " kcal") : ""}
        ${ib.eau ? stat("Eau corporelle", esc(ib.eau) + " L") : ""}
      </div>
      ${ib.cibleMg || ib.cibleMuscle ? `<p>L'objectif n'est pas de maigrir mais de <b>changer la composition</b> : <b>${esc(ib.cibleMg)} kg de gras et +${esc(ib.cibleMuscle)} kg de muscle</b>. Trois leviers : <b>des protéines tous les jours (${tg.p} g)</b>, <b>du renforcement 3 fois par semaine</b> même court, et un déficit calorique léger seulement.</p>` : ""}`;
  }
  const ms = [...(ib && ib.date ? [{ id: "ib", date: ib.date, poids: ib.poids, tgc: ib.tgc, mms: ib.mms, ref: true }] : []), ...Object.entries(S.measures).map(([id, m]) => ({ id, ...m }))].sort((a, b) => b.date.localeCompare(a.date));
  $("#measures").innerHTML = ms.length ? `<table><thead><tr><th>Date</th><th>Poids</th><th>Gras</th><th>Muscle</th><th></th></tr></thead><tbody>${ms.map(m => `<tr><td class="num">${esc(dateOf(m.date).toLocaleDateString("fr-FR"))}</td><td class="num">${m.poids ? esc(m.poids) + " kg" : "–"}</td><td class="num">${m.tgc ? esc(m.tgc) + " %" : "–"}</td><td class="num">${m.mms ? esc(m.mms) + " kg" : "–"}</td><td>${m.ref ? `<span class="tag">Bilan</span>` : `<button class="btn ghost sm" data-act="del-measure" data-id="${esc(m.id)}" aria-label="Supprimer">✕</button>`}</td></tr>`).join("")}</tbody></table>` : "";
  $("#keyStatus").textContent = S.settings.apiKey ? "Clé enregistrée sur ce téléphone." : "Pas encore de clé : les fonctions Claude sont désactivées.";
  $("#backupStatus").textContent = S.lastBackup ? "Dernière sauvegarde : " + fmtDate(S.lastBackup) : "Aucune sauvegarde pour l'instant.";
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
  set("#sWeight", s.weight); set("#sBmr", s.bmr); set("#sFactor", s.factor); set("#sDeficit", s.deficit);
  set("#sProt", s.protPerKg); set("#sFat", s.fatPct); set("#sAct", s.actShare); set("#wGoal", s.waterGoal); set("#wMl", s.waterMl); $("#wShow").checked = s.waterShow !== false; renderWaterSettings(); set("#sPrefs", s.prefs);
  set("#sKey", s.apiKey);
}
function renderWaterSettings() {
  const s = S.settings, ml = s.waterMl || 250;
  $("#wOpts").hidden = $("#wMlChips").hidden = s.waterShow === false;
  $$("#wMlChips .chip").forEach(c => c.setAttribute("aria-pressed", String(num(c.dataset.ml) === ml)));
  $("#wSum").textContent = s.waterShow === false ? "Le suivi de l'eau est masqué." : `Objectif : ${s.waterGoal} × ${ml} ml = ${String(r1(s.waterGoal * ml / 1000)).replace(".", ",")} L par jour.`;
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
  if (!S.settings.inbody) msg = `Bienvenue ! Commence par <b>Profil</b> : recopie ton bilan ou restaure ton fichier de profil, pour que tes besoins soient calculés pour toi.`;
  else if (nDays >= 3 && (!S.lastBackup || (Date.now() - dateOf(S.lastBackup)) / 864e5 > 14)) msg = `Pense à faire une sauvegarde de tes données (Profil → Sauvegarde).`;
  b.hidden = !msg;
  b.innerHTML = msg ? `<p class="small">${msg}</p><div><button class="btn sm" data-act="goto-profil">Ouvrir le profil</button></div>` : "";
}
/* ---------- render: dishes tab ---------- */
const DS = { q: "", f: "all", sort: "used" };
function dishUsage() {
  const n = {};
  for (const d of Object.values(S.days)) for (const e of d.entries || []) { const k = e.name.toLowerCase(); n[k] = (n[k] || 0) + 1; }
  return n;
}
function renderDishes() {
  const use = dishUsage(), q = norm(DS.q.trim());
  let list = Object.entries(S.foods).map(([id, f]) => ({ id, f, n: use[f.name.toLowerCase()] || 0, prod: !!f.ean }));
  if (DS.f !== "all") list = list.filter(x => (DS.f === "produit") === x.prod);
  if (q) list = list.filter(x => norm(x.f.name).includes(q));
  list.sort(DS.sort === "az" ? (a, b) => a.f.name.localeCompare(b.f.name) : DS.sort === "prot" ? (a, b) => b.f.p - a.f.p : (a, b) => b.n - a.n || a.f.name.localeCompare(b.f.name));
  $$("#dishFilter .chip").forEach(c => c.setAttribute("aria-pressed", String(c.dataset.df === DS.f)));
  const total = Object.keys(S.foods).length;
  $("#dishList").innerHTML = list.length ? list.map(({ id, f, n, prod }) => `<div class="drow" data-act="edit-dish" data-id="${esc(id)}" role="button" tabindex="0">
      <span class="dtx"><b>${esc(f.name)}</b><span class="muted small">${esc(f.portion)}${prod ? " · produit" : ""}${n ? ` · ${n} fois` : ""}</span>
        <span class="small num"><b>${r0(f.kcal)} kcal</b> · <span style="color:var(--prot);font-weight:700">${r0(f.p)} g protéines</span></span></span>
      <button class="plus" data-act="dish-to-meal" data-id="${esc(id)}" aria-label="Ajouter ${esc(f.name)} à un repas">+</button>
    </div>`).join("")
    : `<p class="muted small">${total ? "Aucun plat ne correspond." : "Aucun plat pour l'instant. Touche « Créer un plat » : tu peux simplement décrire ta recette ou la prendre en photo, Claude remplit la fiche."}</p>`;
}
function openDishToMeal(id) {
  const f = S.foods[id]; if (!f) return;
  const dm = defaultMeal();
  openModal(sheet("Ajouter · " + f.name, `
    <p class="muted small num">${esc(f.portion)} · ${r0(f.kcal)} kcal · ${r0(f.p)} g protéines</p>
    <div class="field"><label>Quantité</label><div class="chips" id="dmQty">${[0.5, 1, 1.5, 2].map(q => `<button class="chip num" data-q="${q}" aria-pressed="${q === 1}">×${q}</button>`).join("")}</div></div>
    <div class="field"><label>Repas</label><div class="mealpick">${MEALS.map(([m, label]) => `<button class="btn ${m === dm ? "primary" : ""}" data-act="dish-add" data-id="${esc(id)}" data-meal="${m}">${MEAL_ICON[m]} ${label}</button>`).join("")}</div></div>
    <p class="muted small">Ajouté au ${esc(S.date === TODAY() ? "jour d'aujourd'hui" : "jour affiché")}.</p>`));
  $("#dmQty").onclick = e => { const c = e.target.closest("[data-q]"); if (!c) return; $$("#dmQty .chip").forEach(x => x.setAttribute("aria-pressed", String(x === c))); };
}
function renderAll() { renderHeader(); renderDishes(); renderBanner(); renderSum(); renderIdeas(); renderMeals(); renderMealSheet(); renderMove(); renderWeek(); renderProfile(); }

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
function toast(msg) { const r = $("#toastRoot"); r.innerHTML = `<div class="toast" role="status">${esc(msg)}</div>`; clearTimeout(toastT); toastT = setTimeout(() => r.innerHTML = "", 2400); }
const sheet = (title, body, extraHead = "") => `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-h"><div class="x"><h2>${esc(title)}</h2><button class="close" data-act="close" aria-label="Fermer">✕</button></div>${extraHead}</div><div class="sheet-b">${body}</div></div>`;

/* ---------- add food ---------- */
let addState = { meal: "dej", cat: "recent", q: "" };
const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function openAdd(meal) {
  addState = { meal, cat: recentFoods().length ? "recent" : "prot", q: "" };
  openModal(sheet("Ajouter · " + mealLabel(meal), `<div id="foodList" class="est"></div>`,
    `<div class="row"><input type="search" id="foodSearch" placeholder="Chercher : skyr, quiche, lentilles…" autocomplete="off" style="flex:3 1 200px"><button class="btn soft" data-act="scan" data-meal="${meal}" style="flex:0 0 auto">Code-barre</button></div><div class="cats" id="foodCats"></div>`));
  const s = $("#foodSearch"); s.addEventListener("input", () => { addState.q = s.value; renderFoodList(); });
  renderFoodList();
}
function renderFoodList() {
  const q = norm(addState.q.trim());
  $("#foodCats").innerHTML = CATS.map(([c, l]) => `<button class="chip" data-act="cat" data-cat="${c}" aria-pressed="${!q && addState.cat === c}">${l}</button>`).join("");
  let list;
  if (q) { const seen = new Set(); list = [...recentFoods(), ...allFoods()].filter(f => { const n = norm(f.name); if (!n.includes(q) || seen.has(n)) return false; seen.add(n); return true; }); }
  else list = addState.cat === "recent" ? recentFoods() : allFoods().filter(f => f.cat === addState.cat);
  $("#foodList").innerHTML = (list.length ? list.slice(0, 80).map(f => `<button class="food" data-act="pick" data-id="${esc(f.id)}">
      <span><div class="nm">${esc(f.name)}</div><div class="mac">${esc(f.portion)} · <b>P ${r1(f.p)}</b> · G ${r1(f.g)} · L ${r1(f.l)}</div></span>
      <span class="k num">${r0(f.kcal)} kcal<span class="plus">+</span></span></button>`).join("")
    : `<p class="muted small">${addState.cat === "mes" && !q ? "Pas encore de plat enregistré." : addState.cat === "recent" && !q ? "Tes aliments récents apparaîtront ici." : "Rien trouvé. Crée ce plat, scanne le code-barre, ou décris-le dans « Raconte ton repas »."}</p>`)
    + `<button class="btn soft sm" data-act="new-dish-from-add" style="justify-self:start;margin-top:8px">Créer un plat${q ? " « " + esc(addState.q.trim()) + " »" : ""}</button>`;
}
const findFood = id => [...recentFoods(), ...allFoods()].find(f => f.id === id);

/* ---------- dish editor ---------- */
function openDish(id, presetName) {
  const f = id ? S.foods[id] : null;
  openModal(sheet(f ? "Modifier le plat" : "Nouveau plat", `
    <div class="ai-box">
      <b>${f ? "Corriger avec Claude" : "Créer avec Claude"}</b>
      <p class="muted small">${f ? "Dis ce qui change (« j'ai mis 2 œufs de plus », « portion plus petite »), Claude met à jour la fiche." : "Décris ton plat comme tu veux : son nom, la recette en vrac, ou une photo de la recette ou de l'assiette. Claude remplit toute la fiche, tu n'as plus qu'à vérifier."}</p>
      <textarea id="dAiText" placeholder="${f ? "Ex. j'ajoute 100 g de feta" : "Ex. ma quiche poireaux-saumon : 1 pâte brisée, 3 œufs, 20 cl de crème, 200 g de saumon fumé, 2 poireaux, gruyère. On la coupe en 6."}"></textarea>
      <div class="row"><label class="btn sm" for="dAiPhoto">Photo…</label><input type="file" id="dAiPhoto" accept="image/*" hidden><span class="note" id="dAiPhotoName" style="flex:1 1 120px"></span><button class="btn primary sm" id="dAi">${f ? "Mettre à jour" : "Remplir la fiche"}</button></div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="dName">Nom</label><input type="text" id="dName" value="${esc(f ? f.name : presetName || "")}" placeholder="Quiche poireaux-saumon"></div>
      <div class="field"><label for="dPortion">Portion</label><input type="text" id="dPortion" value="${esc(f ? f.portion : "1 part")}"></div>
    </div>
    <div class="field"><label for="dRecipe">Ingrédients de la recette (optionnel)</label><textarea id="dRecipe" placeholder="1 pâte brisée, 3 œufs, 20 cl crème, 200 g saumon, 2 poireaux, 50 g emmental">${esc(f?.recipe || "")}</textarea></div>
    <div class="row"><div class="field"><label for="dServ">Nombre de portions</label><input type="number" id="dServ" value="${esc(f?.serv || 4)}" min="1" step="1" inputmode="numeric"></div><button class="btn soft" id="dEstimate" style="align-self:end">Recalculer les valeurs</button></div>
    <div class="note" id="dMsg"></div>
    <div class="form-grid">
      <div class="field"><label for="dK">kcal / portion</label><input type="number" id="dK" inputmode="numeric" value="${f ? r0(f.kcal) : ""}"></div>
      <div class="field"><label for="dP">Protéines (g)</label><input type="number" id="dP" step="0.1" inputmode="decimal" value="${f ? f.p : ""}"></div>
      <div class="field"><label for="dG">Glucides (g)</label><input type="number" id="dG" step="0.1" inputmode="decimal" value="${f ? f.g : ""}"></div>
      <div class="field"><label for="dL">Lipides (g)</label><input type="number" id="dL" step="0.1" inputmode="decimal" value="${f ? f.l : ""}"></div>
    </div>
    <div class="actions"><button class="btn primary" id="dSave">Enregistrer le plat</button>${f ? `<button class="btn ghost danger" data-act="dish-del" data-id="${esc(id)}">Supprimer</button>` : ""}</div>`));
  $("#dAiPhoto").onchange = e => { const x = e.target.files[0]; $("#dAiPhotoName").textContent = x ? "Photo jointe" : ""; };
  $("#dAi").onclick = async () => {
    const text = $("#dAiText").value.trim(), file = $("#dAiPhoto").files[0];
    if (!text && !file) { $("#dMsg").textContent = "Décris le plat ou joins une photo."; $("#dAiText").focus(); return; }
    const btn = $("#dAi"); btn.disabled = true; $("#dMsg").textContent = "Claude prépare la fiche…";
    const current = $("#dName").value.trim() ? { name: $("#dName").value, portion: $("#dPortion").value, recipe: $("#dRecipe").value, servings: num($("#dServ").value, 4), kcal: num($("#dK").value), p: num($("#dP").value), g: num($("#dG").value), l: num($("#dL").value) } : null;
    try {
      const r = await (await AI()).createDish(S.settings.apiKey, { text, files: file ? [file] : [], current, prefs: S.settings.prefs });
      $("#dName").value = r.name; $("#dPortion").value = r.portion; $("#dRecipe").value = r.recipe; $("#dServ").value = r.servings;
      $("#dK").value = r0(r.kcal); $("#dP").value = r1(r.p); $("#dG").value = r1(r.g); $("#dL").value = r1(r.l);
      $("#dMsg").textContent = r.comment + " Vérifie puis enregistre.";
      $("#dAiText").value = ""; $("#dAiPhoto").value = ""; $("#dAiPhotoName").textContent = "";
    } catch (e) { $("#dMsg").textContent = await aiMessage(e); }
    btn.disabled = false;
  };
  $("#dEstimate").onclick = async () => {
    const recipe = $("#dRecipe").value.trim(); if (!recipe) { $("#dMsg").textContent = "Colle d'abord la liste des ingrédients."; return; }
    const btn = $("#dEstimate"); btn.disabled = true; $("#dMsg").textContent = "Claude calcule…";
    try {
      const r = await (await AI()).estimateDish(S.settings.apiKey, { name: $("#dName").value, recipe, servings: num($("#dServ").value, 4) });
      $("#dK").value = r0(r.kcal); $("#dP").value = r1(r.p); $("#dG").value = r1(r.g); $("#dL").value = r1(r.l); $("#dMsg").textContent = r.comment;
    } catch (e) { $("#dMsg").textContent = await aiMessage(e); }
    btn.disabled = false;
  };
  $("#dSave").onclick = () => {
    const name = $("#dName").value.trim(); if (!name) { $("#dName").focus(); return; }
    const nid = id || "d" + uid();
    S.foods[nid] = { ...(f || {}), name: name.slice(0, 120), portion: $("#dPortion").value.trim().slice(0, 80) || "1 portion", kcal: r0($("#dK").value), p: r1($("#dP").value), g: r1($("#dG").value), l: r1($("#dL").value), recipe: $("#dRecipe").value.slice(0, 3000), serv: num($("#dServ").value, 4) };
    save(); closeModal(); renderAll(); toast("Plat enregistré");
  };
}

/* ---------- barcode / label scan ---------- */
let scanner = null;
function stopScanner() { if (scanner) { scanner.stop(); scanner = null; } }
function openScan(meal) {
  const live = canScanLive();
  openModal(sheet("Code-barre · " + mealLabel(meal), `
    ${live ? `<div class="cam"><video id="camVideo" muted playsinline></video><div class="aim"></div><div class="hint" id="camHint">Vise le code-barre</div></div>
      <div class="actions"><button class="btn sm" id="torchBtn" hidden>Lampe</button></div>` : `<p class="note">Le scan en direct n'est pas disponible sur ce navigateur. Tape le numéro sous le code-barre.</p>`}
    <div class="row"><input type="text" id="eanInput" inputmode="numeric" placeholder="Ou tape le numéro : 3017620422003" style="flex:3 1 200px"><button class="btn soft" id="eanGo" style="flex:0 0 auto">Chercher</button></div>
    <div id="scanOut" class="est"></div>
    <p class="note">Produit introuvable ou sans valeurs ? <button class="btn ghost sm" data-act="label-photo" data-meal="${meal}">Photographier l'étiquette</button> et Claude lit le tableau nutritionnel.</p>`), stopScanner);
  $("#eanGo").onclick = () => handleCode($("#eanInput").value, meal);
  if (live) {
    startScanner($("#camVideo"), code => { navigator.vibrate?.(60); $("#eanInput").value = code; handleCode(code, meal); })
      .then(sc => {
        scanner = sc;
        if (sc.torch) { let on = false; const b = $("#torchBtn"); b.hidden = false; b.onclick = () => { on = !on; sc.setTorch(on); b.textContent = on ? "Éteindre la lampe" : "Lampe"; }; }
      })
      .catch(() => { const c = $(".cam"); if (c) c.outerHTML = `<p class="note">Caméra inaccessible. Autorise la caméra pour cette app dans Chrome, ou tape le numéro sous le code-barre.</p>`; });
  }
}
async function handleCode(code, meal) {
  const clean = String(code).replace(/\D/g, ""), out = $("#scanOut");
  if (clean.length < 8) { out.innerHTML = `<p class="note">Numéro trop court : il en faut 8 ou 13 chiffres.</p>`; return; }
  stopScanner(); const cam = $(".cam"); if (cam) cam.hidden = true;
  const known = Object.entries(S.foods).find(([, f]) => f.ean === clean);
  if (known && known[1].per100) { renderProduct({ ...known[1].per100, name: known[1].name, ean: clean, portion: num(known[1].grams, 100), source: "mine", dishId: known[0] }, meal); return; }
  out.innerHTML = `<p class="muted small">Recherche dans Open Food Facts…</p>`;
  try {
    const p = await lookupBarcode(clean);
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
function renderProduct(s, meal) {
  const out = $("#scanOut"); if (!out) return;
  const badge = { off: ["ok", "Trouvé dans Open Food Facts"], etiquette: ["ok", "Lu sur l'étiquette par Claude"], estimation: ["warn", "Valeurs estimées, tableau non lu"], mine: ["ok", "Déjà dans tes produits"] }[s.source] || ["", ""];
  out.innerHTML = `
    <span class="pill ${badge[0]}" style="justify-self:start">${badge[1]}</span>
    ${s.source === "off" && !s.complete ? `<p class="note">Valeurs incomplètes dans la base : vérifie avec le paquet.</p>` : ""}
    <div class="field"><label for="scName">Produit</label><input type="text" id="scName" value="${esc(s.name)}"></div>
    <span class="label">Pour 100 g</span>
    <div class="form-grid">
      <div class="field"><label for="scK">kcal</label><input type="number" id="scK" inputmode="numeric" value="${r0(s.kcal)}"></div>
      <div class="field"><label for="scP">Protéines (g)</label><input type="number" id="scP" step="0.1" inputmode="decimal" value="${r1(s.p)}"></div>
      <div class="field"><label for="scG">Glucides (g)</label><input type="number" id="scG" step="0.1" inputmode="decimal" value="${r1(s.g)}"></div>
      <div class="field"><label for="scL">Lipides (g)</label><input type="number" id="scL" step="0.1" inputmode="decimal" value="${r1(s.l)}"></div>
    </div>
    <div class="field"><label for="scQ">Quantité mangée (g)</label><input type="number" id="scQ" step="5" inputmode="numeric" value="${r0(s.portion)}"></div>
    <div id="scTot" class="est-item" style="grid-template-columns:1fr auto"></div>
    ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}
    <label class="row small" style="gap:8px;flex-wrap:nowrap"><input type="checkbox" id="scKeep" ${s.source === "mine" ? "" : "checked"} style="flex:0 0 auto;width:20px;height:20px"> <span>${s.source === "mine" ? "Mettre à jour dans Mes plats" : "Garder dans Mes plats pour la prochaine fois"}</span></label>
    <div class="actions"><button class="btn primary" id="scAdd">Ajouter au ${esc(mealLabel(meal).toLowerCase())}</button></div>`;
  const calc = () => {
    const q = num($("#scQ").value, 0) / 100;
    const v = { kcal: num($("#scK").value) * q, p: num($("#scP").value) * q, g: num($("#scG").value) * q, l: num($("#scL").value) * q };
    $("#scTot").innerHTML = `<span><b>${r0(v.kcal)} kcal</b> pour ${r0(q * 100)} g ${macroStack(v.p, v.g, v.l)}</span><span class="num small" style="text-align:right"><span style="color:var(--prot)">P ${r1(v.p)}</span> · <span style="color:var(--carb)">G ${r1(v.g)}</span> · <span style="color:var(--fat)">L ${r1(v.l)}</span></span>`;
    return v;
  };
  ["#scK", "#scP", "#scG", "#scL", "#scQ"].forEach(id => $(id).addEventListener("input", calc));
  calc();
  $("#scAdd").onclick = () => {
    const v = calc(), grams = r0(num($("#scQ").value, 0)); if (!grams) { $("#scQ").focus(); return; }
    const name = $("#scName").value.trim() || "Produit";
    if ($("#scKeep").checked) {
      const nid = s.dishId || "d" + uid();
      S.foods[nid] = { name: name.slice(0, 120), portion: grams + " g", grams, kcal: r0(v.kcal), p: r1(v.p), g: r1(v.g), l: r1(v.l), ean: s.ean || "", per100: { kcal: num($("#scK").value), p: num($("#scP").value), g: num($("#scG").value), l: num($("#scL").value) } };
    }
    addEntry(meal, { name, portion: grams + " g", ...v }); closeModal(); toast(name + " ajouté");
  };
}

/* ---------- timer ---------- */
let T = null, audio = null;
function beep(freq = 880, dur = 0.15) { try { if (!audio) return; const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = freq; g.gain.value = 0.15; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur); } catch (e) {} }
function stopTimerResources() { if (T) { clearInterval(T.iv); try { T.lock?.release(); } catch (e) {} T = null; } }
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
    T.end = now + T.s.steps[T.i][1] * 1000; rem = T.s.steps[T.i][1] * 1000; beep(REST_STEPS.has(T.s.steps[T.i][0]) ? 520 : 880); navigator.vibrate?.(120);
  }
  const st = T.s.steps[T.i], nx = T.s.steps[T.i + 1], sec = Math.ceil(rem / 1000), mm = Math.floor(sec / 60), ss = sec % 60;
  const done = T.s.steps.slice(0, T.i).reduce((a, x) => a + x[1], 0) + (st[1] - rem / 1000);
  b.innerHTML = `<span class="label">Étape ${T.i + 1} / ${T.s.steps.length}</span>
    <div class="step" style="color:${REST_STEPS.has(st[0]) ? "var(--muted)" : "var(--ink)"}">${esc(st[0])}</div>
    <div class="clock">${mm ? mm + ":" + pad(ss) : ss}</div>
    <div class="bar"><i style="width:${Math.min(100, done / sessSec(T.s) * 100)}%;background:var(--accent)"></i></div>
    <div class="muted">${nx ? "Ensuite : " + esc(nx[0]) : "Dernière étape !"}</div>
    <div class="actions"><button class="btn" data-act="pause">${T.paused ? "Reprendre" : "Pause"}</button><button class="btn" data-act="skip">Passer</button></div>`;
}
function finishTimer() {
  const s = T.s, min = Math.max(1, Math.round(sessSec(s) / 60));
  $("#timerBody").innerHTML = `<span class="label">Terminé</span><div class="step">Bravo, c'est fait !</div><div class="muted num">${min} min · environ ${actKcal(s.met, min)} kcal</div>
    <div class="actions"><button class="btn primary" data-act="save-sess" data-id="${s.id}">Noter dans ma journée</button><button class="btn ghost" data-act="close">Fermer sans noter</button></div>`;
}

/* ---------- Claude cards ---------- */
let estItems = [], estCtl = null;
async function estimate() {
  const text = $("#mealText").value.trim(), file = $("#mealPhoto").files[0];
  if (!text && !file) { $("#mealText").focus(); return; }
  const out = $("#estOut"), btn = $("#estimateBtn");
  btn.disabled = true; out.innerHTML = `<p class="muted small">Claude réfléchit…</p>`;
  estCtl = new AbortController();
  try {
    const r = await (await AI()).estimateMeal(S.settings.apiKey, { text, files: file ? [file] : [], prefs: S.settings.prefs, signal: estCtl.signal });
    estItems = r.items.slice(0, 15).map(x => ({ name: String(x.name).slice(0, 120), portion: String(x.portion).slice(0, 120), kcal: r0(x.kcal), p: r1(x.p), g: r1(x.g), l: r1(x.l) }));
    renderEst(r.comment);
  } catch (e) { out.innerHTML = `<p class="note">${esc(await aiMessage(e))}</p>`; }
  btn.disabled = false;
}
function renderEst(comment) {
  const out = $("#estOut");
  if (!estItems.length) { out.innerHTML = `<p class="note">Aucun aliment reconnu. Précise un peu la description.</p>`; return; }
  const t = estItems.reduce((a, x) => ({ k: a.k + x.kcal, p: a.p + x.p }), { k: 0, p: 0 });
  out.innerHTML = estItems.map((x, i) => `<div class="est-item"><span><b>${esc(x.name)}</b><br><span class="muted small">${esc(x.portion)}</span></span><span class="num small">${x.kcal} kcal · <b style="color:var(--prot)">${x.p} g P</b> · G ${x.g} · L ${x.l}</span><button class="btn ghost sm" data-act="est-del" data-i="${i}" aria-label="Retirer">✕</button></div>`).join("")
    + (comment ? `<p class="note">${esc(comment)}</p>` : "")
    + `<div class="actions"><button class="btn primary" data-act="est-add">Ajouter (${r0(t.k)} kcal, ${r0(t.p)} g P)</button><button class="btn ghost" data-act="est-clear">Annuler</button></div>`;
}
async function suggest() {
  const d = day(), t = totals(d), tg = targets(d), out = $("#suggestOut"), btn = $("#suggestBtn");
  const cur = MEALS.findIndex(x => x[0] === defaultMeal());
  const next = MEALS.find(([m], i) => i >= cur && !d.entries.some(e => e.meal === m)) || MEALS[cur];
  btn.disabled = true; out.innerHTML = `<p class="muted small">Claude réfléchit…</p>`;
  try {
    const ideas = await (await AI()).suggestMeals(S.settings.apiKey, { prefs: S.settings.prefs, eaten: d.entries.map(e => e.name).join(", "), kcalLeft: Math.max(0, tg.kcal - r0(t.kcal)), protLeft: Math.max(0, tg.p - r0(t.p)), mealLabel: next[1], dishes: Object.values(S.foods).filter(f => !f.ean).map(f => f.name).slice(0, 30).join(", ") });
    out.innerHTML = ideas.map(x => `<div class="est-item" style="grid-template-columns:1fr auto"><span><b>${esc(x.titre)}</b><br><span class="muted small">${esc(x.description)}</span></span><span class="num small" style="text-align:right">${r0(x.kcal)} kcal<br><b style="color:var(--prot)">${r1(x.p)} g P</b></span></div>`).join("") || `<p class="note">Pas d'idée reçue. Réessaie.</p>`;
  } catch (e) { out.innerHTML = `<p class="note">${esc(await aiMessage(e))}</p>`; }
  btn.disabled = false;
}

/* ---------- backup ---------- */
function exportData() {
  const { apiKey, ...settings } = S.settings;
  const data = { app: "coach-recompo", version: 1, exportedAt: new Date().toISOString(), days: S.days, foods: S.foods, measures: S.measures, settings };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `coach-recompo-${TODAY()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  S.lastBackup = TODAY(); save(); renderAll(); toast("Sauvegarde téléchargée");
}
async function importData(file) {
  try {
    const o = JSON.parse(await file.text());
    if (o.app !== "coach-recompo") throw new Error("format");
    Object.assign(S.days, o.days || {}); Object.assign(S.foods, o.foods || {}); Object.assign(S.measures, o.measures || {});
    const key = S.settings.apiKey;
    S.settings = { ...DEFAULTS, ...S.settings, ...(o.settings || {}), apiKey: key };
    save(); fillSettings(); applyTheme(); renderAll(); toast("Données restaurées");
  } catch (e) { toast("Ce fichier n'est pas une sauvegarde Coach Recompo."); }
}

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, d = day();
  switch (a) {
    case "overlay": if (e.target === b && !T) closeModal(); return;
    case "close": return closeModal();
    case "goto-profil": S.tab = "profil"; renderHeader(); return window.scrollTo(0, 0);
    case "open-add": return openAdd(b.dataset.meal);
    case "scan": return openScan(b.dataset.meal);
    case "label-photo": return openLabelPhoto(b.dataset.meal);
    case "cat": addState.cat = b.dataset.cat; addState.q = ""; $("#foodSearch").value = ""; return renderFoodList();
    case "pick": { const f = findFood(b.dataset.id); if (f) { addEntry(addState.meal, f); toast(f.name + " ajouté"); } return; }
    case "new-dish-from-add": return openDish(null, addState.q.trim());
    case "quick": case "idea": { const f = (a === "quick" && S.foods[b.dataset.id]) || FOODS.find(x => x.id === b.dataset.id); if (f) { addEntry(b.dataset.meal, f); toast(f.name + " ajouté"); } return; }
    case "copy-y": { const y = S.days[addDays(S.date, -1)]; y.entries.filter(x => x.meal === b.dataset.meal).forEach(x => addEntry(x.meal, x, x.qty)); return toast("Repas d'hier recopié"); }
    case "qty": {
      const dd = ensureDay(), en = dd.entries.find(x => x.id === b.dataset.id); if (!en) return;
      en.qty = Math.round((en.qty + num(b.dataset.d)) * 2) / 2;
      if (en.qty <= 0) dd.entries = dd.entries.filter(x => x !== en);
      saveDay(); return renderAll();
    }
    case "open-meal": return openMeal(b.dataset.meal);
    case "del-entry": { const dd = ensureDay(); dd.entries = dd.entries.filter(x => x.id !== b.dataset.id); saveDay(); return renderAll(); }
    case "water-set": { const dd = ensureDay(); dd.water = Math.max(0, num(b.dataset.n)); saveDay(); return renderWater(); }
    case "water": { const dd = ensureDay(); dd.water = Math.max(0, (dd.water || 0) + num(b.dataset.d)); saveDay(); return renderSum(); }
    case "log": { const ac = ACTS.find(x => x.id === b.dataset.id); logAct(ac.name, num(b.dataset.min), ac.met, ac.type); return toast(`${ac.name} ${b.dataset.min} min noté`); }
    case "del-act": { const dd = ensureDay(); dd.acts = dd.acts.filter(x => x.id !== b.dataset.id); saveDay(); return renderAll(); }
    case "reroll": challengeIdx = (challengeIdx + 1 + Math.floor(Math.random() * (SESSIONS.length - 1))) % SESSIONS.length; return renderMove();
    case "start": return startTimer(b.dataset.id);
    case "done-sess": { const s = SESSIONS.find(x => x.id === b.dataset.id); logAct(s.name, Math.max(1, Math.round(sessSec(s) / 60)), s.met, s.type); return toast(s.name + " noté"); }
    case "pause": if (T) { if (T.paused) { T.end = Date.now() + T.paused; T.paused = 0; } else T.paused = Math.max(1, T.end - Date.now()); tick(); } return;
    case "skip": if (T) { T.end = Date.now(); T.paused = 0; tick(); } return;
    case "save-sess": { const s = SESSIONS.find(x => x.id === b.dataset.id); logAct(s.name, Math.max(1, Math.round(sessSec(s) / 60)), s.met, s.type); closeModal(); return toast("Séance notée, bravo !"); }
    case "est-del": estItems.splice(num(b.dataset.i), 1); return renderEst("");
    case "est-clear": estItems = []; $("#estOut").innerHTML = ""; return;
    case "est-add": { const m = $("#mealSel").value; estItems.forEach(x => addEntry(m, x)); estItems = []; $("#estOut").innerHTML = ""; $("#mealText").value = ""; $("#mealPhoto").value = ""; $("#photoName").textContent = ""; return toast("Ajouté à ta journée"); }
    case "edit-dish": return openDish(b.dataset.id);
    case "dish-to-meal": return openDishToMeal(b.dataset.id);
    case "dish-add": { const f = S.foods[b.dataset.id], q = num($("#dmQty [aria-pressed=true]")?.dataset.q, 1); if (!f) return; closeModal(); addEntry(b.dataset.meal, f, q); return toast(`${f.name} ajouté au ${mealLabel(b.dataset.meal).toLowerCase()}`); }
    case "dish-del": { const id = b.dataset.id; if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmer la suppression"; return; } delete S.foods[id]; save(); closeModal(); renderAll(); return toast("Plat supprimé"); }
    case "del-dish": if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Supprimer ?"; return; } delete S.foods[b.dataset.id]; save(); return renderAll();
    case "del-measure": delete S.measures[b.dataset.id]; save(); return renderAll();
    case "ib-edit": editingInbody = true; return renderProfile();
    case "ib-cancel": editingInbody = false; return renderProfile();
    case "ib-save": {
      const ib = {}; IB_FIELDS.forEach(([k, , type]) => { const v = $("#ib_" + k).value; ib[k] = type ? v : (v === "" ? null : num(v)); });
      if (!ib.poids) { $("#ib_poids").focus(); return; }
      S.settings.inbody = ib; S.settings.weight = ib.poids; if (ib.bmr) S.settings.bmr = ib.bmr;
      editingInbody = false; save(); fillSettings(); renderAll(); return toast("Bilan enregistré");
    }
  }
});
$$("nav.tabs button").forEach(btn => btn.addEventListener("click", () => { S.tab = btn.dataset.tab; renderHeader(); window.scrollTo(0, 0); }));
$("#prevDay").onclick = () => { S.date = addDays(S.date, -1); renderAll(); };
$("#nextDay").onclick = () => { if (S.date < TODAY()) { S.date = addDays(S.date, 1); renderAll(); } };
$("#dateLabel").onclick = () => { S.date = TODAY(); renderAll(); };
$("#themeChips").addEventListener("click", e => { const c = e.target.closest("[data-theme-pick]"); if (c) { S.settings.theme = c.dataset.themePick; save(); applyTheme(); } });
$("#sessFilter").addEventListener("click", e => { const c = e.target.closest(".chip"); if (c) { S.sessFilter = c.dataset.f; renderMove(); } });
$("#estimateBtn").onclick = estimate;
$("#suggestBtn").onclick = suggest;
$("#mealPhoto").onchange = e => { const f = e.target.files[0]; $("#photoName").textContent = f ? "Photo jointe : " + f.name : ""; };
$("#newDish").onclick = () => openDish(null);
$("#dishSearch").addEventListener("input", e => { DS.q = e.target.value; renderDishes(); });
$("#dishFilter").onclick = e => { const c = e.target.closest("[data-df]"); if (c) { DS.f = c.dataset.df; renderDishes(); } };
$("#dishSort").onchange = e => { DS.sort = e.target.value; renderDishes(); };
$("#exportBtn").onclick = exportData;
$("#importFile").onchange = e => { const f = e.target.files[0]; if (f) importData(f); e.target.value = ""; };
$("#addMeasure").onclick = () => {
  const date = $("#mDate").value || TODAY(), poids = num($("#mPoids").value), tgc = num($("#mTgc").value), mms = num($("#mMms").value);
  if (!poids && !tgc && !mms) { $("#mPoids").focus(); return; }
  S.measures["m" + date.replace(/-/g, "")] = { date, poids: poids || null, tgc: tgc || null, mms: mms || null };
  if (poids) S.settings.weight = poids;
  ["#mPoids", "#mTgc", "#mMms"].forEach(s => $(s).value = "");
  save(); fillSettings(); renderAll(); toast("Mesure ajoutée");
};
$("#wShow").onchange = saveWater;
$("#wGoal").onchange = saveWater;
$("#wMl").onchange = saveWater;
$("#wMlChips").onclick = e => { const c = e.target.closest("[data-ml]"); if (!c) return; $("#wMl").value = c.dataset.ml; saveWater(); };
$("#saveSettings").onclick = () => {
  const s = S.settings;
  s.weight = num($("#sWeight").value, s.weight); s.bmr = num($("#sBmr").value, s.bmr); s.factor = num($("#sFactor").value, s.factor);
  s.deficit = num($("#sDeficit").value, s.deficit); s.protPerKg = num($("#sProt").value, s.protPerKg); s.fatPct = num($("#sFat").value, s.fatPct);
  s.actShare = num($("#sAct").value, s.actShare); s.prefs = $("#sPrefs").value.slice(0, 1500);
  save(); renderAll(); toast("Réglages enregistrés");
};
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
if (!S.settings.seededPdj) {
  const RECIPE = "1 bol de lait demi-écrémé (250 ml), 1 c. à soupe de Poulain Grand Arôme, 1 c. à soupe de cacao Van Houten 100 %, 2 carrés de chocolat aux épices, 2 tranches de brioche La Boulangère, 30 g de pâte à tartiner U";
  for (const id of ["pdj", "pdjw"]) {
    const f = FOODS.find(x => x.id === id);
    if (f && !S.foods[id]) S.foods[id] = { name: f.name, portion: f.portion, kcal: f.kcal, p: f.p, g: f.g, l: f.l, serv: 1, recipe: id === "pdj" ? RECIPE : RECIPE + ", 15 g de whey chocolat" };
  }
  S.settings.seededPdj = true; save();
}
applyTheme();
S.tab = "jour"; // always open on Assiette; a banner points to Profil while it is empty
S.wasToday = true;
$("#mealSel").value = defaultMeal();
$("#mDate").value = TODAY();
fillSettings();
renderAll();
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
