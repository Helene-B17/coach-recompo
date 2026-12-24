// Pixel Watch (Google Health API), straight from the browser: activity is read, meals are sent only if asked for.
// Google sign-in gives a token valid 1 hour; a new one needs a tap (the browser only opens Google's window after a tap).
const CLIENT_ID = "317685269562-jlcov7ksg5dd033hs45032r13nkutque.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const SEND = "https://www.googleapis.com/auth/googlehealth.nutrition.writeonly"; // asked only when meals are sent
const BODY = "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly"; // weight and fat from the scale
const API = "https://health.googleapis.com/v4/users/me";
const TK = "nabooru-watch-token"; // kept apart from the app data: never in backups

let tok = null;
try { tok = JSON.parse(localStorage.getItem(TK) || "null"); } catch { tok = null; }
const keep = t => { tok = t; try { t ? localStorage.setItem(TK, JSON.stringify(t)) : localStorage.removeItem(TK); } catch { /* storage full */ } };
export const hasToken = () => !!tok && tok.exp > Date.now() + 60e3;
export const canSend = () => hasToken() && (tok.s || "").split(" ").includes(SEND);
export const canWeigh = () => hasToken() && (tok.s || "").split(" ").includes(BODY);
export const forget = () => keep(null);

let gisP = null, client = null, pending = null;
// Google's sign-in script, loaded once, before any tap needs it
export function loadGis() {
  if (!gisP) gisP = new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error("gis")); };
    document.head.append(s);
  });
  return gisP;
}
export const gisReady = () => !!window.google?.accounts?.oauth2;

// must be called right inside a tap (no await before it), or the browser blocks Google's window
// send = also ask for the right to write meals, body = to read the scale's weight
export function connect(again, send, body) {
  if (!gisReady()) return Promise.reject(new Error("notready"));
  client ||= google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => { const p = pending; pending = null; if (!p) return; if (r.error || !r.access_token) return p.rej(new Error(r.error || "refused")); keep({ t: r.access_token, s: r.scope || "", exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }); p.res(); },
    error_callback: e => { const p = pending; pending = null; p?.rej(new Error(e?.type || "closed")); },
  });
  return new Promise((res, rej) => { pending = { res, rej }; client.requestAccessToken({ prompt: again ? "" : "consent", scope: [SCOPE, send && SEND, body && BODY].filter(Boolean).join(" ") }); });
}
export function revoke() { const t = tok?.t; forget(); try { if (t && gisReady()) google.accounts.oauth2.revoke(t, () => {}); } catch { /* already gone */ } }

async function call(path, body) {
  if (!hasToken()) throw Object.assign(new Error("expired"), { code: "expired" });
  const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + tok.t, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { forget(); throw Object.assign(new Error("expired"), { code: "expired" }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || "HTTP " + r.status), { code: /NOT_LINKED/.test(JSON.stringify(j)) ? "notlinked" : "http", status: r.status });
  return j;
}

// workouts that start between two local days ("2026-12-13"), end day excluded
export async function exercises(fromKey, toKey) {
  const f = `exercise.interval.civil_start_time >= "${fromKey}T00:00:00" AND exercise.interval.civil_start_time < "${toKey}T00:00:00"`;
  const out = []; let page = "";
  for (let i = 0; i < 10; i++) {
    const j = await call("/dataTypes/exercise/dataPoints?filter=" + encodeURIComponent(f) + (page ? "&pageToken=" + encodeURIComponent(page) : ""));
    for (const p of j.dataPoints || []) {
      const x = p.exercise; if (!x?.interval) continue;
      const st = Date.parse(x.interval.startTime), en = Date.parse(x.interval.endTime), off = parseFloat(x.interval.startUtcOffset) || 0;
      const loc = new Date(st + off * 1000), pad = n => String(n).padStart(2, "0");
      out.push({
        wid: String(p.name || p.dataPointName || "").split("/").pop() || String(st),
        day: `${loc.getUTCFullYear()}-${pad(loc.getUTCMonth() + 1)}-${pad(loc.getUTCDate())}`,
        start: st, end: en, type: x.exerciseType || "", name: x.displayName || "",
        min: Math.max(1, Math.round((parseFloat(x.activeDuration) || (en - st) / 1000) / 60)),
        kcal: Math.round(Number(x.metricsSummary?.caloriesKcal) || 0),
      });
    }
    page = j.nextPageToken; if (!page) break;
  }
  return out;
}
// weigh-ins between two local days, end day excluded: the first of each day -> [{ day, kg, fat }] (kg or fat undefined when not given)
export async function weighIns(fromKey, toKey) {
  const days = {}, pad = n => String(n).padStart(2, "0");
  const read = async (type, field, key, val) => {
    const f = `${field}.sample_time.civil_time >= "${fromKey}T00:00:00" AND ${field}.sample_time.civil_time < "${toKey}T00:00:00"`;
    let page = "";
    for (let i = 0; i < 10; i++) {
      const j = await call(`/dataTypes/${type}/dataPoints?filter=` + encodeURIComponent(f) + (page ? "&pageToken=" + encodeURIComponent(page) : ""));
      for (const p of j.dataPoints || []) {
        const v = val(p), t = Date.parse(v?.at?.physicalTime); if (!t || !(v.n > 0)) continue;
        const loc = new Date(t + (parseFloat(v.at.utcOffset) || 0) * 1000), day = `${loc.getUTCFullYear()}-${pad(loc.getUTCMonth() + 1)}-${pad(loc.getUTCDate())}`;
        const d = days[day] ||= {}; if (!d[key] || t < d[key].t) d[key] = { t, n: v.n };
      }
      page = j.nextPageToken; if (!page) break;
    }
  };
  await read("weight", "weight", "kg", p => p.weight && { at: p.weight.sampleTime, n: Number(p.weight.weightGrams) / 1000 });
  await read("body-fat", "body_fat", "fat", p => p.bodyFat && { at: p.bodyFat.sampleTime, n: Number(p.bodyFat.percentage) });
  return Object.entries(days).map(([day, d]) => ({ day, kg: d.kg?.n, fat: d.fat?.n })).sort((a, b) => a.day.localeCompare(b.day));
}
// total calories (rest included), active calories (null when not given) and steps between two moments
export async function dayTotals(from, to) {
  const body = { range: { startTime: new Date(from).toISOString(), endTime: new Date(to).toISOString() }, windowSize: Math.max(60, Math.floor((to - from) / 1000)) + "s" };
  const sum = (j, f) => (j.rollupDataPoints || []).reduce((a, p) => a + (Number(f(p)) || 0), 0);
  const [c, s, a] = await Promise.all([call("/dataTypes/total-calories/dataPoints:rollUp", body), call("/dataTypes/steps/dataPoints:rollUp", body),
    call("/dataTypes/active-energy-burned/dataPoints:rollUp", body).catch(e => { if (e.code === "expired") throw e; return null; })]);
  return { act: a?.rollupDataPoints?.length ? Math.round(sum(a, p => p.activeEnergyBurned?.kcalSum)) : null, kcal: Math.round(sum(c, p => p.totalCalories?.kcalSum)), steps: Math.round(sum(s, p => p.steps?.countSum)) };
}
// one food eaten -> its name at Google, needed to delete it later. x = { name, meal, at (ms), kcal, p, g, l }
export async function sendMeal(x) {
  const off = -new Date(x.at).getTimezoneOffset() * 60 + "s", gr = v => ({ grams: Math.round(v * 10) / 10 });
  const j = await call("/dataTypes/nutrition-log/dataPoints", { nutritionLog: {
    interval: { startTime: new Date(x.at).toISOString(), endTime: new Date(x.at + 60e3).toISOString(), startUtcOffset: off, endUtcOffset: off },
    foodDisplayName: x.name, mealType: x.meal, energy: { kcal: Math.round(x.kcal) }, totalCarbohydrate: gr(x.g), totalFat: gr(x.l),
    nutrients: [{ nutrient: "PROTEIN", quantity: gr(x.p) }] } });
  if (j.error) throw Object.assign(new Error(j.error.message || "refused"), { code: "http" });
  return j.response?.name || j.response?.dataPointName || "";
}
export async function deleteMeals(names) {
  if (!names.length) return;
  const del = names => call("/dataTypes/nutrition-log/dataPoints:batchDelete", { names });
  let j;
  try { j = await del(names); } catch (e) { // one of them already deleted in Google Health: the others one by one
    if (e.status !== 404) throw e;
    if (names.length > 1) for (const n of names) await deleteMeals([n]);
    return;
  }
  if (j.error) throw Object.assign(new Error(j.error.message || "refused"), { code: "http" });
}
// steps by 5-minute windows between two moments: [{ t (window start, ms), n }], windows with no data left out
export async function stepWindows(from, to) {
  const body = { range: { startTime: new Date(from).toISOString(), endTime: new Date(to).toISOString() }, windowSize: "300s", pageSize: 2000 };
  const out = []; let page = "";
  for (let i = 0; i < 5; i++) {
    const j = await call("/dataTypes/steps/dataPoints:rollUp", page ? { ...body, pageToken: page } : body);
    for (const p of j.rollupDataPoints || []) { const n = Number(p.steps?.countSum) || 0, t = Date.parse(p.startTime); if (n > 0 && t) out.push({ t, n }); }
    page = j.nextPageToken; if (!page) break;
  }
  return out.sort((a, b) => a.t - b.t);
}
